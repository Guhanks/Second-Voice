// Top-level routing:
//   /            landing page (what Second Voice is; for the family to start)
//   /app         the elder's app (one big button), /app?pair=CODE connects it
//   /family/...  the family's app
//   /impact      anonymous impact numbers
//   /partner/... the Partner console (banks, insurers, care homes, NGOs)
//   /ivr         feature-phone helpline simulator (from a demo partner's console)
//   /call?c=CODE the caller's side of a protected call (demo; the family makes the link)
// Old links keep working: "/?demo=1" and "/#setup" open the elder app.
import { lazy, Suspense } from 'react';
import App from './App.jsx';

const FamilyApp = lazy(() => import('./family/FamilyApp.jsx'));
const Landing = lazy(() => import('./landing/Landing.jsx'));
const Impact = lazy(() => import('./landing/Impact.jsx'));
const PartnerApp = lazy(() => import('./partner/PartnerApp.jsx'));
const Helpline = lazy(() => import('./ivr/Helpline.jsx'));
const Caller = lazy(() => import('./call/Caller.jsx'));

export default function Root() {
  const { pathname, search, hash } = window.location;
  const legacyElder = pathname === '/' && (/[?&](demo|debug|case)=/.test(search) || hash === '#setup');
  let page;
  if (pathname.startsWith('/family')) page = <FamilyApp />;
  else if (pathname.startsWith('/impact')) page = <Impact />;
  else if (pathname.startsWith('/partner')) page = <PartnerApp />;
  else if (pathname.startsWith('/ivr')) page = <Helpline />;
  else if (pathname.startsWith('/call')) page = <Caller />;
  else if (pathname.startsWith('/app') || legacyElder) page = <App />;
  else page = <Landing />;
  return <Suspense fallback={null}>{page}</Suspense>;
}
