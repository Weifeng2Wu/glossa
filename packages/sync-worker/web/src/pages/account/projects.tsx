import { FolderSimplePlusIcon, MagnifyingGlassIcon, TrashIcon } from "@phosphor-icons/react";
import { useId, useMemo, useState } from "react";
import { IconButton } from "../../components/button";
import { useConfirm } from "../../components/dialog";
import { EmptyState } from "../../components/states";
import { useToast } from "../../components/toast";
import { useI18n } from "../../i18n";
import { api } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import { useAccount } from "./context";
import { PageHead } from "./page-head";
import { ProjectRow } from "./project-row";

type Sort = "recent" | "size" | "name";

export function ProjectsPage() {
  const { t, lang } = useI18n();
  const { data, token, reload } = useAccount();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const searchId = useId();
  const sortId = useId();

  const projects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = data.projects.filter((project) =>
      needle ? `${project.name} ${project.projectId}`.toLowerCase().includes(needle) : true,
    );
    const collator = new Intl.Collator(lang);
    return list.sort((a, b) =>
      sort === "size"
        ? b.totalBytes - a.totalBytes
        : sort === "name"
          ? collator.compare(a.name, b.name)
          : b.updatedAt - a.updatedAt,
    );
  }, [data.projects, query, sort, lang]);

  if (!data.projects.length) {
    return (
      <>
        <PageHead title={t("projectsTitle")} desc={t("projectsDesc")} />
        <EmptyState icon={<FolderSimplePlusIcon size={22} />} title={t("noProjectsTitle")}>
          {t("noProjectsDesc")}
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHead title={t("projectsTitle")} desc={t("projectsDesc")} />
      <div className="toolbar">
        <label className="search" htmlFor={searchId}>
          <MagnifyingGlassIcon size={15} aria-hidden="true" />
          <span className="sr-only">{t("searchProjects")}</span>
          <input
            id={searchId}
            type="search"
            className="input"
            placeholder={t("searchProjects")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="select-label" htmlFor={sortId}>
          <span>{t("sortLabel")}</span>
          <select
            id={sortId}
            className="input select"
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
          >
            <option value="recent">{t("sortRecent")}</option>
            <option value="size">{t("sortSize")}</option>
            <option value="name">{t("sortName")}</option>
          </select>
        </label>
      </div>

      {projects.length ? (
        <ul className="list list-boxed">
          {projects.map((project) => (
            <ProjectRow
              key={project.projectId}
              project={project}
              action={
                <IconButton
                  label={t("removeProject", { name: project.name })}
                  className="row-action danger"
                  onClick={() =>
                    confirm({
                      title: t("removeTitle", { name: project.name }),
                      body: t("removeBody", { size: formatBytes(project.totalBytes, lang) }),
                      confirmLabel: t("remove"),
                      danger: true,
                      action: async () => {
                        await api.removeProject(token, project.projectId);
                        toast.ok(t("removed", { name: project.name }));
                        reload();
                      },
                    })
                  }
                >
                  <TrashIcon size={16} aria-hidden="true" />
                </IconButton>
              }
            />
          ))}
        </ul>
      ) : (
        <p className="panel-empty">{t("noMatches", { q: query.trim() })}</p>
      )}
    </>
  );
}
