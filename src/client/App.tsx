import { ContactRound, LayoutGrid, PanelLeftClose, UsersRound } from 'lucide-react';
import { Link, NavLink, Outlet, useRouteError, isRouteErrorResponse } from 'react-router-dom';
import styles from './App.module.css';

export function App() {
  return (
    <div className={styles.app}>
      <a className="skipLink" href="#main">
        Skip to content
      </a>
      <aside className={styles.sidebar} aria-label="Workspace navigation">
        <Link className={styles.brand} to="/contacts">
          <span>
            <ContactRound size={24} strokeWidth={1.7} />
          </span>
          <div>
            Contact<span>Workspace</span>
          </div>
        </Link>
        <div className={styles.workspace}>
          <span className={styles.workspaceIcon}>
            <LayoutGrid size={18} />
          </span>
          <div>
            My workspace<small>Contact management</small>
          </div>
          <PanelLeftClose size={16} className={styles.workspaceMark} />
        </div>
        <p className={styles.navLabel}>WORKSPACE</p>
        <nav>
          <NavLink to="/contacts" className={({ isActive }) => (isActive ? styles.active : '')}>
            <UsersRound size={19} />
            Contacts
          </NavLink>
        </nav>
        <div className={styles.sidebarFooter}>
          <span className={styles.footerIcon}>
            <ContactRound size={19} />
          </span>
          <div>
            A place for every contact<small>Organize. Update. Stay connected.</small>
          </div>
        </div>
      </aside>
      <div className={styles.body}>
        <header className={styles.topbar}>
          <span>
            Workspace <span className={styles.divider}>/</span> <strong>Contacts</strong>
          </span>
          <span className={styles.topbarLabel}>Your relationships, in one place</span>
        </header>
        <main id="main" className={styles.main}>
          <Outlet />
        </main>
        <footer className={styles.footer}>
          Contact Workspace<span>Made for meaningful connections</span>
        </footer>
      </div>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  return (
    <main className={styles.routeError}>
      <ContactRound size={40} />
      <h1>
        {isRouteErrorResponse(error) && error.status === 404
          ? 'Page not found'
          : 'Unable to open this page'}
      </h1>
      <p>Please return to your contacts and try again.</p>
      <a href="/contacts" className="button primary">
        Go to contacts
      </a>
    </main>
  );
}
