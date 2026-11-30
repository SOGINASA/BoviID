import { homeOf, useAuth } from './auth'
import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useMe } from '@/api/queries'
import { AuthProvider } from './auth'
import { Shell } from './Shell'
import { RequirePermission } from './RequireRole'
import { ErrorState, Skeleton } from '@/ui/States'
import { ApiError } from '@/api/client'

const LandingPage = lazy(() => import('@/features/landing/LandingPage'))
const LoginPage = lazy(() => import('@/features/auth/LoginPage'))
const TodayPage = lazy(() => import('@/features/today/TodayPage'))
const HerdPage = lazy(() => import('@/features/herd/HerdPage'))
const GapsPage = lazy(() => import('@/features/herd/GapsPage'))
const GroupsPage = lazy(() => import('@/features/groups/GroupsPage'))
const ReproAnalyticsPage = lazy(() => import('@/features/herd/ReproAnalyticsPage'))
const ModelPage = lazy(() => import('@/features/herd/ModelPage'))
const AnimalsPage = lazy(() => import('@/features/animals/AnimalsPage'))
const PassportPage = lazy(() => import('@/features/passport/PassportPage'))
const PrintPage = lazy(() => import('@/features/passport/PrintPage'))
const MilkListPrintPage = lazy(() => import('@/features/today/MilkListPrintPage'))
const NewEventPage = lazy(() => import('@/features/events/NewEventPage'))
const ImportsPage = lazy(() => import('@/features/imports/ImportsPage'))
const ImportReportPage = lazy(() => import('@/features/imports/ImportReportPage'))
const ReviewPage = lazy(() => import('@/features/imports/ReviewPage'))
const DocBatchPage = lazy(() => import('@/features/imports/documents/DocBatchPage'))
const UsersPage = lazy(() => import('@/features/admin/UsersPage'))
const AuditPage = lazy(() => import('@/features/admin/AuditPage'))
const VerifyPage = lazy(() => import('@/features/public-verify/VerifyPage'))

function PageFallback() {
  return (
    <div className="space-y-3" aria-busy>
      <Skeleton className="h-7 w-64" />
      <Skeleton className="w-96" />
      <Skeleton className="mt-6 h-64 w-full" />
    </div>
  )
}

const S = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<PageFallback />}>{children}</Suspense>
)

/** Loads the session; unauthenticated users go to /login and come back after. */
function Authed({ bare }: { bare?: boolean }) {
  const me = useMe()
  const loc = useLocation()
  if (me.isPending) return bare ? null : <BootSkeleton />
  if (me.error instanceof ApiError && me.error.status === 401)
    return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  if (me.error)
    return (
      <div className="p-6">
        <ErrorState error={me.error} onRetry={() => me.refetch()} />
      </div>
    )
  if (!me.data) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  return (
    <AuthProvider me={me.data}>
      {bare ? (
        <S>
          <Outlet />
        </S>
      ) : (
        <Shell />
      )}
    </AuthProvider>
  )
}

function BootSkeleton() {
  return (
    <div className="min-h-screen pl-[var(--sidebar-w)] tablet:pl-0">
      <div className="h-[var(--topbar-h)] border-b border-border" />
      <div className="mx-auto max-w-[1328px] px-6 py-6">
        <PageFallback />
      </div>
    </div>
  )
}

const imports = 'зоотехнику, ветврачу и руководителю'

export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <S>
        <LandingPage />
      </S>
    ),
  },
  {
    path: '/login',
    element: (
      <S>
        <LoginPage />
      </S>
    ),
  },
  {
    path: '/verify/:token',
    element: (
      <S>
        <VerifyPage />
      </S>
    ),
  },
  {
    element: <Authed bare />,
    children: [
      { path: '/animals/:id/print', element: <PrintPage /> },
      { path: '/print/milk-list', element: <MilkListPrintPage /> },
    ],
  },
  {
    element: <Authed />,
    children: [
      { path: '/home', element: <HomeRedirect /> },
      {
        path: '/today',
        element: (
          <S>
            <TodayPage />
          </S>
        ),
      },
      {
        path: '/herd',
        element: (
          <S>
            <HerdPage />
          </S>
        ),
      },
      {
        path: '/herd/gaps',
        element: (
          <S>
            <GapsPage />
          </S>
        ),
      },
      {
        path: '/herd/groups',
        element: (
          <S>
            <GroupsPage />
          </S>
        ),
      },
      {
        path: '/herd/reproduction',
        element: (
          <S>
            <RequirePermission any={['repro:read']} who="зоотехнику, ветврачу и руководителю">
              <ReproAnalyticsPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/herd/model',
        element: (
          <S>
            <ModelPage />
          </S>
        ),
      },
      {
        path: '/animals',
        element: (
          <S>
            <AnimalsPage />
          </S>
        ),
      },
      {
        path: '/animals/:id',
        element: (
          <S>
            <PassportPage />
          </S>
        ),
      },
      {
        path: '/events/new/:type',
        element: (
          <S>
            <NewEventPage />
          </S>
        ),
      },
      {
        path: '/imports',
        element: (
          <S>
            <RequirePermission any={['imports:read']} who={imports}>
              <ImportsPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/imports/review',
        element: (
          <S>
            <RequirePermission any={['imports:write']} who="зоотехнику и ветврачу">
              <ReviewPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/imports/documents/:id',
        element: (
          <S>
            <RequirePermission any={['imports:read']} who={imports}>
              <DocBatchPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/imports/:id',
        element: (
          <S>
            <RequirePermission any={['imports:read']} who={imports}>
              <ImportReportPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/admin/users',
        element: (
          <S>
            <RequirePermission any={['users:write']} who="руководителю">
              <UsersPage />
            </RequirePermission>
          </S>
        ),
      },
      {
        path: '/admin/audit',
        element: (
          <S>
            <RequirePermission any={['audit:read']} who="руководителю">
              <AuditPage />
            </RequirePermission>
          </S>
        ),
      },
      { path: '*', element: <NotFound /> },
    ],
  },
])

function NotFound() {
  return (
    <div className="py-10">
      <h1 className="text-xl">Страница не найдена</h1>
      <p className="mt-2 text-muted">Проверьте адрес или воспользуйтесь поиском по номеру животного.</p>
    </div>
  )
}

/** /home → the start screen of the signed-in role. */
function HomeRedirect() {
  const { me } = useAuth()
  return <Navigate to={homeOf(me.user.role)} replace />
}
