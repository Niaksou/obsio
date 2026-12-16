import {
  CalendarCheck,
  ClipboardCheck,
  Factory,
  KeyRound,
  LifeBuoy,
  LogOut,
  Menu,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { authClient } from '../auth-client.js';
import { disablePush } from '../push/push.js';
import { HelpButton } from '../tours/HelpButton.js';
import { useTours } from '../tours/TourProvider.js';
import { useMe, useRole } from '../queries.js';
import { AnnouncementBanners } from './AnnouncementBanners.js';
import { LicenceBanner } from './LicenceBanner.js';
import { usePageViews } from './usePageViews.js';
import { Logo } from './Logo.js';

const SITE_PATHS = /^\/(?:$|sites\/|reserves\/|etages\/|imports\/|batiments\/)/;

/** Icônes de l'interface : une seule taille, un seul trait, couleur du texte. */
const iconProps = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const;

/** Choix de l'organisation active, affiché seulement si l'utilisateur en a plusieurs. */
function OrganisationSwitcher() {
  const { data: organisations } = authClient.useListOrganizations();
  const { data: active } = authClient.useActiveOrganization();
  if (!organisations || organisations.length < 2) return null;

  return (
    <select
      aria-label="Organisation"
      value={active?.id ?? ''}
      onChange={(event) =>
        void authClient.organization.setActive({ organizationId: event.target.value })
      }
    >
      {!active && <option value="">Choisir une organisation</option>}
      {organisations.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

/** Marque : le logo, qui ramène à la liste des sites. */
function Brand() {
  return (
    <Link to="/" className="brand">
      <Logo />
    </Link>
  );
}

function NavItem({
  to,
  icon,
  active,
  tour,
  state,
  children,
}: {
  to: string;
  icon: ReactNode;
  active?: boolean;
  /** État transmis à la page ouverte (page d'origine pour le support). */
  state?: unknown;
  /** Repère des tutoriels. */
  tour?: string;
  children: ReactNode;
}) {
  return (
    <NavLink
      to={to}
      state={state}
      data-tour={tour}
      className={
        active === undefined ? undefined : ({ isActive }) => (active || isActive ? 'active' : '')
      }
    >
      {icon}
      <span>{children}</span>
    </NavLink>
  );
}

/** Lien vers la console, affiché seulement aux membres de l'équipe Obsio. */
function ConsoleLink() {
  const { data: me } = useMe();
  if (!me?.user.staff) return null;
  return (
    <NavItem to="/console" icon={<KeyRound {...iconProps} />}>
      Console Obsio
    </NavItem>
  );
}

/** Aide et support, pour tous : la page d'où l'on vient est jointe à la demande. */
function SupportLink() {
  const { pathname } = useLocation();
  return (
    <NavItem to="/support" state={{ from: pathname }} icon={<LifeBuoy {...iconProps} />}>
      Aide et support
    </NavItem>
  );
}

/** Initiales du nom affiché (« Camille Test » → « CT »). */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((part) => part!.charAt(0).toLocaleUpperCase('fr')).join('') || '?';
}

/** Lien vers « Mon compte » : pastille aux initiales, nom, et ce que fait le lien. */
function AccountLink({ name }: { name: string }) {
  return (
    <NavLink to="/compte" className="account-link" data-tour="account-link">
      <span className="avatar" aria-hidden>
        {initials(name)}
      </span>
      <span className="account-text">
        <span className="account-name">{name}</span>
        <small>Mon compte</small>
      </span>
    </NavLink>
  );
}

/**
 * Volet « Plus » de la barre d'onglets (téléphone) : compte, organisation,
 * tutoriels, organisation et déconnexion. Fenêtre modale native (focus, Échap).
 */
function MoreSheet({
  open,
  onClose,
  name,
  manager,
  onSignOut,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  manager: boolean;
  onSignOut: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="more"
      aria-label="Plus"
      onClose={onClose}
      // Toucher le fond (hors du volet) le ferme.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="more-body">
        <AccountLink name={name} />
        <nav className="nav" aria-label="Autres rubriques">
          {manager && (
            <NavItem tour="nav-organisation" to="/organisation" icon={<Users {...iconProps} />}>
              Organisation
            </NavItem>
          )}
          <SupportLink />
          <ConsoleLink />
        </nav>
        <div className="more-session">
          <HelpButton inline onStart={onClose} />
          <OrganisationSwitcher />
          <button type="button" className="quiet session-out" onClick={onSignOut}>
            <LogOut {...iconProps} />
            <span>Se déconnecter</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function Layout({ fullBleed = false }: { fullBleed?: boolean }) {
  const { data: session } = authClient.useSession();
  // Un collaborateur ne voit que ses réserves : ni sites, ni échéances, ni organisation.
  const manager = useRole() !== 'collaborateur';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { unseen } = useTours();
  const [moreOpen, setMoreOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  // Le volet se ferme dès qu'on change de page.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMoreOpen(false);
  }
  usePageViews(pathname);
  // Tout ce qui se trouve dans un site (plans, réserves, rapports) relève de la rubrique Sites.
  const inSites = SITE_PATHS.test(pathname);
  const inMore = /^\/(?:compte|organisation|support)(?:\/|$)/.test(pathname);
  const main = (
    <main className={fullBleed ? 'main main-full' : 'main'}>
      {session && <LicenceBanner />}
      {session && <AnnouncementBanners />}
      <Outlet />
    </main>
  );

  async function signOut() {
    // L'appareil ne reçoit plus les notifications de ce compte (un autre peut s'y connecter).
    await disablePush().catch(() => undefined);
    await authClient.signOut();
    navigate('/connexion', { replace: true });
  }

  // Sans session (connexion, invitation) : la marque seule au-dessus du formulaire.
  if (!session) {
    return (
      <div className="public">
        <header className="public-head">
          <Brand />
        </header>
        {main}
      </div>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Navigation principale">
          {manager && (
            <NavItem tour="nav-sites" to="/" icon={<Factory {...iconProps} />} active={inSites}>
              Sites
            </NavItem>
          )}
          <NavItem
            tour="nav-mes-reserves"
            to="/mes-reserves"
            icon={<ClipboardCheck {...iconProps} />}
          >
            Mes réserves
          </NavItem>
          {manager && (
            <>
              <NavItem
                tour="nav-verifications"
                to="/verifications"
                icon={<CalendarCheck {...iconProps} />}
              >
                Échéances de contrôle
              </NavItem>
              <NavItem tour="nav-organisation" to="/organisation" icon={<Users {...iconProps} />}>
                Organisation
              </NavItem>
            </>
          )}
          <SupportLink />
          <ConsoleLink />
        </nav>
        <div className="session">
          <HelpButton />
          <OrganisationSwitcher />
          <AccountLink name={session.user.name} />
          <button type="button" className="quiet session-out" onClick={signOut}>
            <LogOut {...iconProps} />
            <span>Se déconnecter</span>
          </button>
        </div>
      </aside>
      {main}
      {/* Téléphone : barre d'onglets en bas, à portée du pouce. */}
      <nav className="tabbar" aria-label="Navigation principale">
        <NavItem
          tour="nav-mes-reserves"
          to="/mes-reserves"
          icon={<ClipboardCheck {...iconProps} />}
        >
          Mes réserves
        </NavItem>
        {manager && (
          <>
            <NavItem tour="nav-sites" to="/" icon={<Factory {...iconProps} />} active={inSites}>
              Sites
            </NavItem>
            <NavItem
              tour="nav-verifications"
              to="/verifications"
              icon={<CalendarCheck {...iconProps} />}
            >
              Échéances
            </NavItem>
          </>
        )}
        <button
          type="button"
          className={inMore ? 'active' : undefined}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          data-tour="nav-plus"
          onClick={() => setMoreOpen(true)}
        >
          <Menu {...iconProps} />
          <span>Plus</span>
          {unseen && <span className="help-dot" aria-label="nouveau tutoriel" />}
        </button>
      </nav>
      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        name={session.user.name}
        manager={manager}
        onSignOut={() => void signOut()}
      />
    </div>
  );
}
