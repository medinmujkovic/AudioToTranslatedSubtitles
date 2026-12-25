// Routes: every screen has its own address, so the back button, bookmarks and shared links work.
import { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider, Link } from "react-router-dom";
import { PrefsProvider, useT } from "./lib/prefs";
import { SessionProvider } from "./lib/session";
import { ToastProvider } from "./components/ui";
import Layout from "./components/Layout";
import Home from "./pages/Home";
import Projects from "./pages/Projects";
import { Login, Register, Recover } from "./pages/Auth";
import Account from "./pages/Account";
import Admin from "./pages/Admin";
import Legal from "./pages/Legal";
// the editor is loaded only when it is opened, so the other pages stay small and fast
const Editor = lazy(() => import("./editor/Editor"));
const Ed = () => <Suspense fallback={<div className="ed-empty"><span className="spinner" /></div>}><Editor /></Suspense>;

function NotFound() { const t = useT(); return <div className="card center rise" style={{ maxWidth: 480, margin: "10vh auto" }}><h1>404</h1><p className="mu">{t("notFound")}</p><Link to="/" className="btn pri">{t("goHome")}</Link></div>; }

const router = createBrowserRouter([{
  element: <Layout />,
  children: [
    { path: "/", element: <Home /> },
    { path: "/projects", element: <Projects /> },
    { path: "/editor", element: <Ed /> },
    { path: "/editor/classic", element: null },
    { path: "/editor/:id", element: <Ed /> },
    { path: "/login", element: <Login /> },
    { path: "/register", element: <Register /> },
    { path: "/recover", element: <Recover /> },
    { path: "/account", element: <Account /> },
    { path: "/admin", element: <Admin /> },
    { path: "/terms", element: <Legal kind="terms" /> },
    { path: "/privacy", element: <Legal kind="privacy" /> },
    { path: "*", element: <NotFound /> },
  ],
}]);

export default function App() {
  return <PrefsProvider><SessionProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></SessionProvider></PrefsProvider>;
}
