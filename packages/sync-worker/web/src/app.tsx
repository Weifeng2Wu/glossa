import { ConfirmProvider } from "./components/dialog";
import { ToastProvider } from "./components/toast";
import { I18nProvider } from "./i18n";
import { RouterProvider, useRouter } from "./lib/router";
import { AccountApp } from "./pages/account/shell";
import { AdminPage } from "./pages/admin";
import { AuthDonePage } from "./pages/auth-done";
import { LandingPage } from "./pages/landing";
import { NotFoundPage } from "./pages/not-found";
import { ThemeProvider } from "./theme";

function Routes() {
  const { path } = useRouter();
  if (path === "/") return <LandingPage />;
  if (path === "/account" || path.startsWith("/account/")) return <AccountApp />;
  if (path === "/admin") return <AdminPage />;
  if (path === "/auth/done") return <AuthDonePage />;
  return <NotFoundPage />;
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <ConfirmProvider>
            <RouterProvider>
              <Routes />
            </RouterProvider>
          </ConfirmProvider>
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
