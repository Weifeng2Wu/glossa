"use client";

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { errorMessage, useI18n } from "@/features/i18n";
import { appStorage, onStorageRefreshed } from "@/lib/storage/app-storage";
import type { SelectionAttachment } from "@/types/editor-selection";
import type { Paper } from "@/types/papers";
import {
  AcademicClient,
  type AcademicConfig,
  type AcademicMessage,
  type AgentCatalog,
  type ConversationPreview,
  type ConversationSummary,
  type EditPermission,
  type GeneratedImage,
  type MarketSkill,
  type SessionResult,
  type SkillMetadata,
} from "./academic-client";
import { readConfig } from "./academic-config";
import type { ChatImage } from "./chat-input";
import { prepareChatVision } from "./chat-vision";
import { EXTERNAL_AGENTS } from "./external-agent-catalog";
import { buildSharedMemoryPrompt, MEMORY_CHANGED_EVENT } from "./memory";
import { withPaperContext } from "./paper-context";
import { withSelectionContext } from "./selection-context";
import {
  type SubagentRunCard,
  type SubagentRunHandle,
  startSubagentDelegation,
} from "./subagent-runner";
import { SwarmController, type SwarmSnapshot } from "./swarm/controller";
import {
  defaultSpecialty,
  delegationTargets,
  displaySwarmPrompt,
  SWARM_RUN_MARKER,
  swarmBridgePayload,
  swarmTask,
} from "./swarm/settings";
import { useAgentApiKey } from "./use-agent-api-key";

type DisplayMessage = AcademicMessage & { id: string };
function displayMessages(messages: AcademicMessage[]): DisplayMessage[] {
  return messages.map((message) => ({
    ...message,
    content: message.role === "user" ? displaySwarmPrompt(message.content) : message.content,
    id: crypto.randomUUID(),
  }));
}

/** A `/swarm` message waiting for the user's confirmation. */
export type PendingSwarm = {
  task: string;
  draft: string;
  images: ChatImage[];
  selections: SelectionAttachment[];
  papers: readonly Paper[];
};

function abortDelegations(map: Map<string, SubagentRunHandle>) {
  for (const handle of map.values()) handle.cancelAll();
  map.clear();
}

export function useAcademicAgent({
  directory,
  pendingMessage,
  onPendingMessageSent,
  enabled = true,
  beforeTurn,
  afterTurn,
}: {
  directory?: string;
  pendingMessage?: string | null;
  onPendingMessageSent?: () => void;
  enabled?: boolean;
  beforeTurn?: () => Promise<void>;
  afterTurn?: () => Promise<void>;
}) {
  const { t } = useI18n();
  // Long-lived listeners read the translator through a ref so they follow a language switch.
  const translate = useRef(t);
  translate.current = t;
  const storageKey = `glossa-agent-config-v1:${directory ?? ""}`;
  const [config, setConfig] = useState(() => readConfig(storageKey));
  const [persistedConfig, setPersistedConfig] = useState<string | null>(null);
  const [configSaveError, setConfigSaveError] = useState<string | null>(null);
  const [loadedDirectory, setLoadedDirectory] = useState(directory);
  const { apiKey, setApiKey, apiKeyLoading, apiKeySaved, apiKeyError } = useAgentApiKey(config);
  const imageGenerationCredential = {
    protocol: "" as const,
    provider: "glossa-imagegen",
    baseUrl: config.imageGeneration.baseUrl,
  };
  const webSearchCredential = {
    protocol: "" as const,
    provider: "glossa-web-search",
    baseUrl: config.webSearch.baseUrl,
  };
  const {
    apiKey: webSearchApiKey,
    setApiKey: setWebSearchApiKey,
    apiKeyLoading: webSearchApiKeyLoading,
    apiKeySaved: webSearchApiKeySaved,
    apiKeyError: webSearchApiKeyError,
  } = useAgentApiKey(webSearchCredential);
  const {
    apiKey: imageGenerationApiKey,
    setApiKey: setImageGenerationApiKey,
    apiKeyLoading: imageGenerationApiKeyLoading,
    apiKeySaved: imageGenerationApiKeySaved,
    apiKeyError: imageGenerationApiKeyError,
  } = useAgentApiKey(imageGenerationCredential);
  const settingsSaveError =
    configSaveError ??
    (!enabled
      ? null
      : apiKeyError === "load"
        ? t("agent.settings.keyLoadFailed")
        : apiKeyError === "save"
          ? t("agent.settings.keySaveFailed")
          : imageGenerationApiKeyError === "load"
            ? t("agent.settings.keyLoadFailed")
            : imageGenerationApiKeyError === "save"
              ? t("agent.settings.keySaveFailed")
              : webSearchApiKeyError === "load"
                ? t("agent.settings.keyLoadFailed")
                : webSearchApiKeyError === "save"
                  ? t("agent.settings.keySaveFailed")
                  : null);
  const [catalog, setCatalog] = useState<SkillMetadata[]>([]);
  const [market, setMarket] = useState<MarketSkill[]>([]);
  const [connectionTest, setConnectionTest] = useState<{
    configuration: string;
    milliseconds: number;
  } | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const connectionCheck = useRef<symbol | null>(null);
  const [connectionTestError, setConnectionTestError] = useState<{
    configuration: string;
    message: string;
  } | null>(null);
  const utilityOperation = useRef<symbol | null>(null);
  const [connected, setConnected] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [historyPreview, setHistoryPreview] = useState<ConversationPreview | null>(null);
  const [working, setWorking] = useState(false);
  const [session, setSession] = useState<SessionResult | null>(null);
  const [configured, setConfigured] = useState("");
  const [memoryVersion, setMemoryVersion] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMemoryChanged = () => setMemoryVersion((value) => value + 1);
    window.addEventListener(MEMORY_CHANGED_EVENT, onMemoryChanged);
    return () => window.removeEventListener(MEMORY_CHANGED_EVENT, onMemoryChanged);
  }, []);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [permissions, setPermissions] = useState<EditPermission[]>([]);
  const [subagentRuns, setSubagentRuns] = useState<SubagentRunCard[]>([]);
  const [swarm, setSwarm] = useState<SwarmSnapshot | null>(null);
  const [swarmPending, setSwarmPending] = useState<PendingSwarm | null>(null);
  const [swarmViewOpen, setSwarmViewOpen] = useState(false);
  const swarmRef = useRef<SwarmController | null>(null);
  const closeSwarm = (reason: string) => {
    void swarmRef.current?.close(reason);
  };
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState("");
  const clientRef = useRef<AcademicClient | null>(null);
  const activeDelegations = useRef(new Map<string, SubagentRunHandle>());
  const configRef = useRef(config);
  configRef.current = config;
  const directoryRef = useRef(directory);
  directoryRef.current = directory;
  const cancelSubagentTask = (requestId: string, index: number) => {
    activeDelegations.current.get(requestId)?.cancelTask(index);
  };
  const receivedPending = useRef<string | null>(null);
  const streamingId = useRef<string | null>(null);
  const generatedImages = useRef<GeneratedImage[]>([]);
  const visionAbort = useRef<AbortController | null>(null);
  const lifecycle = useRef(0);
  const automaticAttempts = useRef({ connect: "", configure: "" });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const configuration = JSON.stringify({
    ...config,
    apiKey,
    imageGenerationApiKey,
    webSearchApiKey,
    memoryVersion,
  });
  const dirty = configured !== configuration;
  const settingsSaved =
    loadedDirectory === directory &&
    persistedConfig === JSON.stringify(config) &&
    (!enabled || apiKeySaved) &&
    imageGenerationApiKeySaved &&
    webSearchApiKeySaved &&
    !settingsSaveError;

  useEffect(() => {
    const storedConfig = readConfig(storageKey);
    setConfig(storedConfig);
    setPersistedConfig(null);
    setConfigSaveError(null);
    setLoadedDirectory(directory);
    setCatalog([]);
    setMarket([]);
    setConnectionTest(null);
    utilityOperation.current = null;
    setConnected(false);
    setConversations([]);
    setHistoryPreview(null);
    setWorking(false);
    setSession(null);
    setConfigured("");
    setMessages([]);
    setPermissions([]);
    setSubagentRuns([]);
    setInput("");
    setError(null);
    setActivity("");
    automaticAttempts.current = { connect: "", configure: "" };
    receivedPending.current = null;
    streamingId.current = null;
    return () => {
      abortDelegations(activeDelegations.current);
      void swarmRef.current?.close("the project changed");
      swarmRef.current = null;
      setSwarm(null);
      setSwarmViewOpen(false);
      setSwarmPending(null);
      visionAbort.current?.abort();
      lifecycle.current += 1;
      const client = clientRef.current;
      clientRef.current = null;
      void client?.disconnect();
    };
  }, [directory, storageKey]);

  useEffect(() => {
    setConnected(false);
    setSession(null);
    setWorking(false);
    setPermissions([]);
    if (!enabled) {
      abortDelegations(activeDelegations.current);
      void swarmRef.current?.close("the built-in Agent was turned off");
      swarmRef.current = null;
      setSwarm(null);
      setSwarmViewOpen(false);
      setSwarmPending(null);
      setSubagentRuns([]);
      automaticAttempts.current = { connect: "", configure: "" };
      visionAbort.current?.abort();
      lifecycle.current += 1;
      const client = clientRef.current;
      clientRef.current = null;
      void client?.disconnect();
    }
  }, [enabled]);

  // Cloud Sync can bring the model service from another device.
  useEffect(
    () =>
      onStorageRefreshed("glossa-agent-config-v1:", () =>
        setConfig((current) => {
          const stored = readConfig(storageKey);
          return JSON.stringify(stored) === JSON.stringify(current) ? current : stored;
        }),
      ),
    [storageKey],
  );

  useEffect(() => {
    if (loadedDirectory !== directory) return;
    try {
      const serialized = JSON.stringify(config);
      appStorage.setItem(storageKey, serialized);
      setPersistedConfig(serialized);
      setConfigSaveError(null);
    } catch (caught) {
      setConfigSaveError(errorMessage(caught, translate.current));
    }
  }, [config, directory, loadedDirectory, storageKey]);

  useEffect(() => {
    if (!enabled || !pendingMessage) {
      receivedPending.current = null;
      return;
    }
    if (receivedPending.current === pendingMessage) return;
    receivedPending.current = pendingMessage;
    setInput((current) => (current ? `${current}\n\n${pendingMessage}` : pendingMessage));
    onPendingMessageSent?.();
  }, [enabled, pendingMessage, onPendingMessageSent]);

  async function connect() {
    if (!directory || working) return;
    if (!enabledRef.current) {
      setWorking(true);
      setError(null);
      try {
        const result = await invoke<AgentCatalog>("agent_shared_skills", {
          request: { type: "catalog" },
        });
        setCatalog(result.skills);
        setMarket(result.market);
        setConfig((current) => ({ ...current, skillIds: result.skills.map((skill) => skill.id) }));
        setConnected(true);
      } catch (caught) {
        setError(errorMessage(caught, translate.current));
      } finally {
        setWorking(false);
      }
      return;
    }
    setWorking(true);
    setError(null);
    const generation = lifecycle.current;
    await clientRef.current?.disconnect();
    if (generation !== lifecycle.current) return;
    const client = new AcademicClient((event) => {
      if (clientRef.current !== client) return;
      if (event.type === "text_delta") {
        setMessages((current) =>
          current.map((message) =>
            message.id === streamingId.current
              ? { ...message, content: message.content + event.text }
              : message,
          ),
        );
      } else if (event.type === "permission_request") {
        setPermissions((current) => [...current, event]);
      } else if (event.type === "permission_resolved") {
        setPermissions((current) => current.filter((permission) => permission.id !== event.id));
      } else if (event.type === "subagent_request") {
        const startedAt = Date.now();
        const cards: SubagentRunCard[] = event.tasks.map((task, index) => ({
          id: `${event.id}:${index}`,
          requestId: event.id,
          index,
          agentId: task.agentId,
          task: task.task,
          status: "running",
          summary: "",
          startedAt,
        }));
        setSubagentRuns((current) => [...current, ...cards]);
        const cwd = directoryRef.current;
        if (!cwd) {
          const results = event.tasks.map((task) => ({
            agentId: task.agentId,
            ok: false,
            error: translate.current("agent.openProject"),
            durationMs: 0,
          }));
          void client.request("subagent_result", { requestId: event.id, results }).catch(() => {});
          return;
        }
        const handle = startSubagentDelegation({
          tasks: event.tasks,
          cwd,
          config: configRef.current,
          translate: translate.current,
          onTaskUpdate: (index, update) => {
            const cardId = `${event.id}:${index}`;
            setSubagentRuns((current) =>
              current.map((card) => (card.id === cardId ? { ...card, ...update } : card)),
            );
          },
        });
        activeDelegations.current.set(event.id, handle);
        void handle.promise.then((results) => {
          activeDelegations.current.delete(event.id);
          if (clientRef.current === client) {
            void client
              .request("subagent_result", { requestId: event.id, results })
              .catch(() => {});
          }
        });
      } else if (event.type === "swarm_request") {
        const controller = swarmRef.current;
        const respond = (payload: { ok: boolean; result?: unknown; error?: string }) =>
          void client.request("swarm_result", { requestId: event.id, ...payload }).catch(() => {});
        if (controller?.state.status !== "running") {
          respond({ ok: false, error: translate.current("agent.swarm.errors.noRun") });
          return;
        }
        void controller.handle(event.action, event.params).then(
          (result) => respond({ ok: true, result }),
          (caught: unknown) =>
            respond({ ok: false, error: errorMessage(caught, translate.current) }),
        );
      } else if (event.type === "tool_start" || event.type === "tool_end") {
        setActivity(
          event.isError ? translate.current("agent.toolFailed", { tool: event.tool }) : event.tool,
        );
      } else if (event.type === "image_generated" && streamingId.current) {
        const image = { ...event, src: convertFileSrc(event.path) };
        generatedImages.current.push(image);
        setMessages((current) =>
          current.map((message) =>
            message.id === streamingId.current
              ? { ...message, generatedImages: [...(message.generatedImages ?? []), image] }
              : message,
          ),
        );
      } else if (event.type === "status") setActivity(event.status);
      else if (event.type === "fatal" || event.type === "exit") {
        abortDelegations(activeDelegations.current);
        closeSwarm("the Agent runtime stopped");
        clientRef.current = null;
        setConnected(false);
        setSession(null);
        setPermissions([]);
        setWorking(false);
        setError(
          event.type === "exit"
            ? translate.current("agent.errors.disconnected")
            : event.key
              ? translate.current(event.key)
              : event.error,
        );
      }
    });
    clientRef.current = client;
    try {
      const { skills, market } = await client.connect();
      if (clientRef.current === client) {
        setCatalog(skills);
        setMarket(market);
        setConfig((current) => ({ ...current, skillIds: skills.map((skill) => skill.id) }));
        setConnected(true);
        return client;
      }
    } catch (caught) {
      if (clientRef.current === client) setError(errorMessage(caught, translate.current));
    } finally {
      if (clientRef.current === client) setWorking(false);
    }
  }

  async function requestOperation<Result>(
    type: string,
    payload: Record<string, unknown>,
    needsModel = true,
  ): Promise<Result> {
    if (["market_change", "skill_import", "skill_import_github", "skill_preview"].includes(type))
      return invoke<Result>("agent_shared_skills", {
        request: { ...payload, type: type === "market_change" ? "skill_install" : type },
      });
    if (!directory) throw new Error(t("agent.openProject"));
    if (!enabledRef.current) {
      throw new Error(t("agent.errors.disabledWhileExternal"));
    }
    if (needsModel || type === "test_connection" || type === "list_models") {
      if (apiKeyLoading) throw new Error(t("agent.settings.keyLoading"));
      if (apiKeyError === "load") throw new Error(t("agent.settings.keyLoadFailed"));
    }
    if (working || utilityOperation.current) throw new Error(t("agent.working"));
    if (needsModel && (!config.model.trim() || (!config.protocol && !config.provider.trim())))
      throw new Error(t("agent.settings.configureModel"));
    const operation = Symbol(type);
    utilityOperation.current = operation;
    let client: AcademicClient | null | undefined;
    try {
      client = clientRef.current ?? (await connect());
      if (!client || clientRef.current !== client || utilityOperation.current !== operation)
        throw new Error(t("agent.settings.connectionFailed"));
      setWorking(true);
      setError(null);
      const result = await client.request<Result>(type, payload);
      if (clientRef.current !== client) throw new Error(t("agent.settings.connectionFailed"));
      return result;
    } finally {
      if (utilityOperation.current === operation) {
        utilityOperation.current = null;
        if (client && clientRef.current === client) setWorking(false);
      }
    }
  }

  async function generateCommitMessage(text: string) {
    const result = await requestOperation<{ text: string }>("git_commit", {
      ...config,
      apiKey,
      text,
    });
    return result.text;
  }

  async function generateFormatSkill(text: string) {
    const result = await requestOperation<{ text: string }>("format_skill_generate", {
      ...config,
      apiKey,
      text,
    });
    return result.text;
  }

  async function testConnection(testConfig: AcademicConfig = config, testKey = apiKey) {
    if (connectionCheck.current) return;
    const operation = Symbol("model-check");
    connectionCheck.current = operation;
    const scope = JSON.stringify({ ...testConfig, apiKey: testKey });
    setConnectionTest(null);
    setConnectionTestError(null);
    setTestingConnection(true);
    const started = Date.now();
    try {
      await invoke("academic_api_request", {
        request: { ...testConfig, apiKey: testKey, type: "test_connection" },
      });
      setConnectionTest({
        configuration: scope,
        milliseconds: Date.now() - started,
      });
    } catch (caught) {
      setConnectionTestError({
        configuration: scope,
        message: errorMessage(caught, translate.current),
      });
    } finally {
      connectionCheck.current = null;
      setTestingConnection(false);
    }
  }

  async function fetchModels(modelConfig: AcademicConfig, modelKey: string) {
    return invoke<import("./academic-client").ModelDiscoveryResult>("academic_api_request", {
      request: { ...modelConfig, apiKey: modelKey, type: "list_models" },
    });
  }

  async function testWebSearch() {
    if (webSearchApiKeyLoading) throw new Error(t("agent.settings.keyLoading"));
    if (!webSearchApiKey.trim()) throw new Error(t("agent.settings.webSearchKeyMissing"));
    await invoke("academic_api_request", {
      request: {
        type: "test_web_search",
        webSearch: config.webSearch,
        webSearchApiKey,
      },
    });
    return true;
  }

  async function changeSkill(skillId: string, install: boolean) {
    try {
      const result = await requestOperation<AgentCatalog>(
        "market_change",
        { skillId, install },
        false,
      );
      setCatalog(result.skills);
      setMarket(result.market);
      setConfig((current) => ({ ...current, skillIds: result.skills.map((skill) => skill.id) }));
      setConfig((current) => ({ ...current, skillIds: result.skills.map((skill) => skill.id) }));
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function refreshSkills() {
    try {
      const result = await invoke<AgentCatalog>("agent_shared_skills", {
        request: { type: "catalog" },
      });
      setCatalog(result.skills);
      setMarket(result.market);
      setConfig((current) => ({ ...current, skillIds: result.skills.map((skill) => skill.id) }));
      if (result.updateError) setError(result.updateError);
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function uploadSkill(mode: boolean | "zip") {
    try {
      setError(null);
      const { open } = await import("@tauri-apps/plugin-dialog");
      const sourcePath = await open({
        directory: mode === true,
        multiple: false,
        filters:
          mode === true
            ? undefined
            : [{ name: "Skill", extensions: mode === "zip" ? ["zip", "skill"] : ["md"] }],
      });
      if (!sourcePath || typeof sourcePath !== "string") return;
      const result = await requestOperation<AgentCatalog>("skill_import", { sourcePath }, false);
      setCatalog(result.skills);
      setMarket(result.market);
      setConfig((current) => ({ ...current, skillIds: result.skills.map((skill) => skill.id) }));
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function importGitHubSkill(url: string) {
    try {
      setError(null);
      const result = await requestOperation<AgentCatalog>(
        "skill_import_github",
        { url: url.trim() },
        false,
      );
      setCatalog(result.skills);
      setMarket(result.market);
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function previewSkill(skillId: string) {
    const result = await requestOperation<{ instructions: string }>(
      "skill_preview",
      { skillId },
      false,
    );
    return result.instructions;
  }

  async function loadHistory() {
    try {
      const result = await requestOperation<{ sessions: ConversationSummary[] }>(
        "history_list",
        {},
        false,
      );
      setConversations(result.sessions);
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function previewConversation(sessionKey: string) {
    setHistoryPreview(null);
    try {
      const result = await requestOperation<ConversationPreview>(
        "history_read",
        { sessionKey },
        false,
      );
      setHistoryPreview(result);
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function renameConversation(sessionKey: string, title: string) {
    try {
      const result = await requestOperation<{ sessions: ConversationSummary[] }>(
        "history_rename",
        { sessionKey, title },
        false,
      );
      setConversations(result.sessions);
      setHistoryPreview((current) =>
        current?.key === sessionKey ? { ...current, title: title.trim() } : current,
      );
      return true;
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
      return false;
    }
  }

  async function deleteConversation(sessionKey: string) {
    try {
      const result = await requestOperation<{
        sessions: ConversationSummary[];
        deletedCurrent: boolean;
      }>("history_delete", { sessionKey }, false);
      setConversations(result.sessions);
      setHistoryPreview((current) => (current?.key === sessionKey ? null : current));
      if (result.deletedCurrent) {
        setSession(null);
        setConfigured("");
        setMessages([]);
        setPermissions([]);
        setSubagentRuns([]);
        setActivity("");
      }
      return true;
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
      return false;
    }
  }

  async function configure(
    resume: boolean,
    sessionKey?: string,
    { preserveInput = false }: { preserveInput?: boolean } = {},
  ) {
    const generation = lifecycle.current;
    try {
      if (webSearchApiKeyLoading) throw new Error(t("agent.settings.keyLoading"));
      if (config.imageGeneration.model.trim() && imageGenerationApiKeyLoading)
        throw new Error(t("agent.settings.keyLoading"));
      const memoryPrompt = buildSharedMemoryPrompt(directory);
      const effectivePersonalPrompt = [config.personalPrompt, memoryPrompt]
        .filter(Boolean)
        .join("\n\n");
      const subagentsPayload = config.subagents?.enabled
        ? {
            enabled: true,
            agents: delegationTargets(config.swarm?.profiles ?? [], (agentId) =>
              defaultSpecialty(agentId, t),
            ).map(({ agentId, specialty }) => ({
              id: agentId,
              name: EXTERNAL_AGENTS.find((candidate) => candidate.id === agentId)?.name ?? agentId,
              enabled: true,
              specialty,
            })),
          }
        : undefined;
      const result = await requestOperation<SessionResult>("configure", {
        ...config,
        subagents: subagentsPayload,
        swarm: swarmBridgePayload(config.swarm),
        personalPrompt: effectivePersonalPrompt,
        apiKey,
        imageGenerationApiKey,
        webSearchApiKey,
        resume,
        ...(sessionKey ? { sessionKey } : {}),
      });
      setSession(result);
      setConfigured(configuration);
      setMessages(displayMessages(result.messages));
      setPermissions([]);
      setSubagentRuns([]);
      setActivity("");
      if (!preserveInput) setInput("");
      return true;
    } catch (caught) {
      if (generation === lifecycle.current) setError(errorMessage(caught, translate.current));
      return false;
    }
  }

  async function send(
    draft = input.trim(),
    images: ChatImage[] = [],
    selections: SelectionAttachment[] = [],
    papers: readonly Paper[] = [],
    { swarmConfirmed = false }: { swarmConfirmed?: boolean } = {},
  ) {
    const client = clientRef.current;
    if (
      !enabledRef.current ||
      !client ||
      !session ||
      dirty ||
      working ||
      visionAbort.current ||
      !draft.trim()
    )
      return false;
    const swarmText = swarmTask(draft);
    const swarmSettings = config.swarm;
    if (swarmText !== null) {
      if (
        !swarmSettings?.enabled ||
        !swarmSettings.profiles.some((profile) => profile.enabled && profile.roles.length) ||
        !swarmBridgePayload(swarmSettings)
      ) {
        setError(t("agent.swarm.errors.notEnabled"));
        return false;
      }
      if (!swarmText) {
        setError(t("agent.swarm.errors.emptyTask"));
        return false;
      }
      if (!directory) return false;
      if (swarmSettings.confirmBeforeStart && !swarmConfirmed) {
        setSwarmPending({ task: swarmText, draft, images, selections, papers });
        setInput("");
        return false;
      }
    }
    setSwarmPending(null);
    const text = withSelectionContext(
      withPaperContext(swarmText ?? draft.trim(), papers),
      selections,
    );
    const assistantId = crypto.randomUUID();
    let swarmController: SwarmController | null = null;
    streamingId.current = assistantId;
    generatedImages.current = [];
    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: swarmText !== null ? `/swarm ${text}` : text,
      },
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setInput("");
    setWorking(true);
    setError(null);
    const abort = new AbortController();
    visionAbort.current = abort;
    try {
      const prepared = await prepareChatVision(
        text,
        images,
        session.supportsImages === true,
        t("agent.settings.visionConfigMissing"),
        abort.signal,
        directory,
      );
      if (clientRef.current !== client || !enabledRef.current)
        throw new Error(t("agent.errors.sessionChanged"));
      abort.signal.throwIfAborted();
      await beforeTurn?.();
      abort.signal.throwIfAborted();
      if (swarmText !== null && swarmSettings && directory) {
        await swarmRef.current?.close("a new run started");
        const controller: SwarmController = new SwarmController({
          settings: swarmSettings,
          config: configRef.current,
          project: directory,
          goal: swarmText,
          onChange: (snapshot) => {
            if (swarmRef.current === controller) setSwarm(snapshot);
          },
        });
        swarmRef.current = controller;
        setSwarmViewOpen(true);
        swarmController = controller;
        setSwarm(controller.state);
        await controller.open();
        abort.signal.throwIfAborted();
      }
      const promptPayload = {
        text: swarmController ? `${SWARM_RUN_MARKER}\n${prepared.text}` : prepared.text,
        ...(prepared.images.length ? { images: prepared.images } : {}),
      };
      // A swarm turn lasts as long as the run, beyond the usual prompt timeout.
      const result =
        swarmController && swarmSettings
          ? await client.request<{ messages: AcademicMessage[] }>(
              "prompt",
              promptPayload,
              (swarmSettings.maxMinutes + 10) * 60_000,
            )
          : await client.request<{ messages: AcademicMessage[] }>("prompt", promptPayload);
      if (clientRef.current === client) {
        const nextMessages = displayMessages(result.messages);
        const lastAssistant = [...nextMessages]
          .reverse()
          .find((message) => message.role === "assistant");
        if (lastAssistant && generatedImages.current.length)
          lastAssistant.generatedImages = [...generatedImages.current];
        setMessages(nextMessages);
      }
      return true;
    } catch (caught) {
      if (clientRef.current === client) setError(errorMessage(caught, translate.current));
      if (clientRef.current === client) setInput((current) => current || draft);
      return false;
    } finally {
      if (visionAbort.current === abort) visionAbort.current = null;
      await swarmController?.close("finished");
      await afterTurn?.().catch((caught: unknown) =>
        setError(errorMessage(caught, translate.current)),
      );
      if (clientRef.current === client) {
        setWorking(false);
        setPermissions([]);
        streamingId.current = null;
      }
    }
  }

  async function permission(id: string, allow: boolean) {
    try {
      await clientRef.current?.request("permission", { permissionId: id, allow });
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function stop() {
    abortDelegations(activeDelegations.current);
    closeSwarm("stopped by the user");
    visionAbort.current?.abort();
    try {
      await clientRef.current?.request("abort");
    } catch (caught) {
      setError(errorMessage(caught, translate.current));
    }
  }

  async function disconnect() {
    abortDelegations(activeDelegations.current);
    closeSwarm("the Agent was disconnected");
    visionAbort.current?.abort();
    const client = clientRef.current;
    clientRef.current = null;
    await client?.disconnect();
    setConnected(false);
    setSession(null);
    setWorking(false);
    setPermissions([]);
  }

  // Connect first so the runtime's skill catalog settles before configuring the session.
  const automaticActions = useRef({ connect, configure });
  automaticActions.current = { connect, configure };
  const modelConfigured = Boolean(
    config.model.trim() && (config.protocol || config.provider.trim()),
  );
  const credentialsReady =
    !apiKeyLoading &&
    apiKeyError !== "load" &&
    !webSearchApiKeyLoading &&
    (!config.imageGeneration.model.trim() || !imageGenerationApiKeyLoading);
  useEffect(() => {
    if (
      !enabled ||
      !directory ||
      loadedDirectory !== directory ||
      !modelConfigured ||
      !credentialsReady ||
      working ||
      utilityOperation.current ||
      (session && (!dirty || messages.length > 0))
    )
      return;
    const scope = JSON.stringify([directory, configuration]);
    const phase = connected ? "configure" : "connect";
    if (automaticAttempts.current[phase] === scope) return;
    automaticAttempts.current[phase] = scope;
    if (connected) {
      void automaticActions.current.configure(!session, undefined, { preserveInput: true });
    } else {
      void automaticActions.current.connect();
    }
  }, [
    enabled,
    directory,
    loadedDirectory,
    modelConfigured,
    credentialsReady,
    working,
    session,
    dirty,
    messages.length,
    connected,
    configuration,
  ]);

  return {
    directory,
    config,
    configReady: loadedDirectory === directory,
    setConfig,
    apiKey,
    apiKeyLoading,
    imageGenerationApiKey,
    webSearchApiKey,
    webSearchApiKeyLoading,
    webSearchApiKeySaved,
    setWebSearchApiKey,
    setImageGenerationApiKey,
    imageGenerationApiKeyLoading,
    settingsSaved,
    settingsSaveError,
    fetchModels,
    testWebSearch,
    setApiKey,
    catalog,
    market,
    testConnection,
    testingConnection,
    connectionTestError:
      connectionTestError?.configuration === JSON.stringify({ ...config, apiKey })
        ? connectionTestError.message
        : null,
    changeSkill,
    refreshSkills,
    uploadSkill,
    importGitHubSkill,
    previewSkill,
    conversations,
    historyPreview,
    setHistoryPreview,
    loadHistory,
    previewConversation,
    renameConversation,
    deleteConversation,
    generateCommitMessage,
    generateFormatSkill,
    connectionTest:
      connectionTest?.configuration === JSON.stringify({ ...config, apiKey })
        ? connectionTest
        : null,
    connected,
    working,
    session,
    dirty,
    messages,
    permissions,
    subagentRuns,
    cancelSubagentTask,
    swarm,
    swarmPending,
    swarmViewOpen,
    setSwarmViewOpen,
    confirmSwarm: () => {
      const pending = swarmPending;
      if (!pending) return Promise.resolve(false);
      return send(pending.draft, pending.images, pending.selections, pending.papers, {
        swarmConfirmed: true,
      });
    },
    cancelSwarmStart: () => {
      const pending = swarmPending;
      setSwarmPending(null);
      if (pending) setInput((current) => current || pending.draft);
    },
    // Stopping the swarm ends the coordinator's turn too, so it cannot carry on alone.
    stopSwarm: () => void stop(),
    cancelSwarmWorker: (workerId: string) => {
      void swarmRef.current?.cancel(workerId).catch(() => {});
    },
    swarmChanges: (workerId: string) => swarmRef.current?.changes(workerId) ?? Promise.resolve([]),
    applySwarmFile: (workerId: string, path: string) =>
      swarmRef.current?.applyFile(workerId, path) ?? Promise.resolve(),
    input,
    setInput,
    error: error ?? settingsSaveError,
    activity,
    streaming: working && streamingId.current !== null,
    connect,
    disconnect,
    configure,
    send,
    permission,
    stop,
  };
}

export type AcademicAgentController = ReturnType<typeof useAcademicAgent>;
