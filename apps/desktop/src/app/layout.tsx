import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import { ExternalLinkHandler } from "@/components/external-link-handler";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/features/i18n";
import { AutomaticUpdates } from "@/features/settings/components/automatic-updates";
import { DEFAULT_THEME, THEME_IDS } from "@/features/settings/lib/theme";
import { StorageProvider, StorageThemeSync } from "@/lib/storage/storage-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Glossa",
  description: "AI-native LaTeX editor",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}>
        <ThemeProvider
          attribute="class"
          defaultTheme={DEFAULT_THEME}
          themes={THEME_IDS}
          enableSystem={false}
          enableColorScheme={false}
          disableTransitionOnChange
        >
          <StorageProvider>
            <I18nProvider>
              <StorageThemeSync />
              <ToastProvider>
                <ExternalLinkHandler />
                <AutomaticUpdates />
                {children}
              </ToastProvider>
            </I18nProvider>
          </StorageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
