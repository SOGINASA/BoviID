import { RouterProvider } from 'react-router-dom'
import { Providers } from './providers'
import { router } from './router'
import { setUnauthorizedHandler } from '@/api/client'

// Session expired mid-work → back to login, then return to the same page.
setUnauthorizedHandler(() => {
  const from = window.location.pathname + window.location.search
  router.navigate('/login', { replace: true, state: { from } })
})

export function App() {
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  )
}
