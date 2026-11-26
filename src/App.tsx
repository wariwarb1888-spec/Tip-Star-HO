import { Compass } from 'lucide-react';
import { RouterProvider, useRouter } from './lib/router';
import { AuthProvider, useAuth } from './lib/authContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { DiscoverPage } from './pages/DiscoverPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { CreatorProfilePage } from './pages/CreatorProfilePage';
import { ProjectPage } from './pages/ProjectPage';
import { CreatorOnboardingPage } from './pages/CreatorOnboardingPage';
import { CreatorStudioPage } from './pages/CreatorStudioPage';
import { CategoryPage } from './pages/CategoryPage';
import { OrgPublicPage } from './pages/OrgPublicPage';
import { JoinPage, LoginPage } from './pages/JoinAndLoginPages';
import {
  AccountRecoveryPage,
  AdminBootstrapPage,
  PasswordResetPage,
  VerifyEmailPage,
} from './pages/AuthRecoveryPages';
import { AccountSettingsPage } from './pages/AccountSettingsPage';
import { RoleWorkspacesPage } from './pages/RoleWorkspacesPage';
import { DashboardsPage } from './pages/DashboardsPage';
import { AdminPortalPage } from './pages/AdminPortalPage';
import {
  AboutPage,
  HowItWorksPage,
  LegalPage,
  SupportPage,
} from './pages/InfoAndLegalPages';
import { EmptyState } from './components/EmptyState';

function AppRoutes() {
  const { pathname } = useRouter();
  const { creator } = useAuth();

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminPortalPage />;
  }

  const renderPage = () => {
    if (pathname === '/' || pathname === '') {
      return <HomePage />;
    }
    if (pathname === '/discover') {
      return <DiscoverPage />;
    }
    if (pathname === '/projects') {
      return <ProjectsPage />;
    }
    if (pathname === '/how-it-works') {
      return <HowItWorksPage />;
    }
    if (pathname === '/about') {
      return <AboutPage />;
    }
    if (pathname === '/login') {
      return <LoginPage />;
    }
    if (pathname === '/join') {
      return <JoinPage />;
    }
    if (pathname === '/creator-onboarding') {
      return <CreatorOnboardingPage />;
    }
    if (pathname === '/studio') {
      return <CreatorStudioPage />;
    }
    if (pathname === '/verify-email') {
      return <VerifyEmailPage />;
    }
    if (pathname === '/reset-password') {
      return <PasswordResetPage />;
    }
    if (pathname === '/recover') {
      return <AccountRecoveryPage />;
    }
    if (pathname === '/admin-setup') {
      return <AdminBootstrapPage />;
    }
    if (pathname === '/settings') {
      return <AccountSettingsPage />;
    }
    if (pathname === '/workspace') {
      return <RoleWorkspacesPage />;
    }
    if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
      return <DashboardsPage />;
    }
    if (pathname === '/support') {
      return <SupportPage />;
    }
    if (pathname === '/legal/terms') {
      return <LegalPage doc="terms" />;
    }
    if (pathname === '/legal/privacy') {
      return <LegalPage doc="privacy" />;
    }
    if (pathname === '/legal/guidelines') {
      return <LegalPage doc="guidelines" />;
    }

    const handleMatch = pathname.match(/^\/@([^/]+)\/?$/);
    if (handleMatch) {
      return (
        <CreatorProfilePage
          username={decodeURIComponent(handleMatch[1])}
          signedInCreator={creator}
        />
      );
    }

    const creatorMatch = pathname.match(/^\/creator\/([^/]+)\/?$/);
    if (creatorMatch) {
      return (
        <CreatorProfilePage
          username={decodeURIComponent(creatorMatch[1])}
          signedInCreator={creator}
        />
      );
    }

    const projectMatch = pathname.match(/^\/project\/([^/]+)\/?$/);
    if (projectMatch) {
      return (
        <ProjectPage
          slug={decodeURIComponent(projectMatch[1])}
          signedInCreator={creator}
        />
      );
    }

    const categoryMatch = pathname.match(/^\/category\/([^/]+)\/?$/);
    if (categoryMatch) {
      return <CategoryPage slug={decodeURIComponent(categoryMatch[1])} />;
    }

    const orgMatch = pathname.match(/^\/org\/([^/]+)\/?$/);
    if (orgMatch) {
      return <OrgPublicPage slug={decodeURIComponent(orgMatch[1])} />;
    }

    return (
      <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <EmptyState
          icon={<Compass className="h-6 w-6" aria-hidden="true" />}
          title="Page not found"
          description="The page you requested could not be found on TIPSTARS."
          primaryAction={{ label: 'Return Home', to: '/' }}
          secondaryAction={{ label: 'Discover Creators', to: '/discover' }}
        />
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#0B1D33]">
      <Navbar />
      <main className="flex-1">{renderPage()}</main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterProvider>
          <AppRoutes />
        </RouterProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
