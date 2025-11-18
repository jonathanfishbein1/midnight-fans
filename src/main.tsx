import React from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from '@mui/material'
import { setNetworkId, NetworkId } from '@midnight-ntwrk/midnight-js-network-id'
import CssBaseline from '@mui/material/CssBaseline'
import '@midnight-ntwrk/dapp-connector-api'
import * as pino from 'pino'

import { createTheme, alpha } from '@mui/material'

import { useEffect, useState, useContext } from 'react'
import { Box } from '@mui/material'
import { Post, DeployedPostContext, DeployedPostProvider, type PostDeployment } from './Post'
import { type Observable } from 'rxjs'
import {
  Purchase, DeployedPurchaseContext, DeployedPurchaseProvider, type DeployedPurchaseAPIProvider
  , type PurchaseDeployment
} from './Purchase'
import * as AcceptPurchase
 from './AcceptPurchase'
import { Buffer } from 'buffer'

const midnightGrey = alpha('#a8a8a8', 0.7)

globalThis.Buffer = Buffer

export const theme = createTheme({
  typography: {
    fontFamily: 'Helvetica',
    allVariants: {
      color: 'white',
    },
  },
  palette: {
    primary: {
      main: midnightGrey,
      light: alpha(midnightGrey, 0.5),
      dark: alpha(midnightGrey, 0.9),
    },
    secondary: {
      main: '#8c8c8c',
    },
    background: {
      default: '#464655',
    },
  },
})

export const MainLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
  return (
    <Box sx={{ minHeight: '100vh', overflow: 'hidden' }}>
      <Box sx={{ px: 10, position: 'relative', height: '100%' }}>
        <img
          src="/logo-render.png"
          alt="logo-image"
          height={607}
          style={{ position: 'absolute', zIndex: 1, left: '2vw', top: '5vh' }}
        />
        <Box
          sx={{
            zIndex: 999,
            position: 'relative',
            display: 'flex',
            justifyContent: 'center',
            gap: '5px',
            rowGap: '5px',
            alignItems: 'center',
            height: '100%',
            py: '10vh',
            px: '15vw',
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  )
}

/**
 * The root bulletin post application component.
 *
 * @remarks
 * The {@link App} component requires a `<DeployedpostProvider />` parent in order to retrieve
 * information about current bulletin post deployments.
 *
 * @internal
 */
const PostApp: React.FC = () => {
  const postApiProvider: any = useContext(DeployedPostContext)
  const [postDeployments, setpostDeployments] = useState<Array<Observable<PostDeployment>>>([])

  console.log('postApiProvider ', postApiProvider)
  useEffect(() => {
    const subscription = postApiProvider.postDeployments$.subscribe(setpostDeployments)

    return () => {
      subscription.unsubscribe()
    }
  }, [postApiProvider])

  return (
    <Box sx={{ background: '#000', minHeight: '100vh' }}>
      <MainLayout>
        <Post postDeployment$={postDeployments[0]} />
      </MainLayout>
    </Box>
  )
}

const PurchaseApp: React.FC = () => {
  const purchaseApiProvider: any = useContext(DeployedPurchaseContext)
  const [purchaseDeployments, setpurchaseDeployments] = useState<Array<Observable<PurchaseDeployment>>>([])

  useEffect(() => {
    const subscription = purchaseApiProvider.purchaseDeployments$.subscribe(setpurchaseDeployments)

    return () => {
      subscription.unsubscribe()
    }
  }, [purchaseApiProvider])

  return (
    <Box sx={{ background: '#000', minHeight: '100vh' }}>
      <MainLayout>
        <Purchase purchaseDeployment$={purchaseDeployments[0]}/>
      </MainLayout>
    </Box>
  )
}

const AcceptPurchaseApp: React.FC = () => {
  const acceptPurchaseApiProvider: any = useContext(AcceptPurchase.DeployedAcceptPurchaseContext)
  const [acceptPurchaseDeployments, setaccptPurchaseDeployments] = useState<Array<Observable<AcceptPurchase.AcceptPurchaseDeployment>>>([])

  useEffect(() => {
    const subscription = acceptPurchaseApiProvider.purchaseDeployments$.subscribe(setaccptPurchaseDeployments)

    return () => {
      subscription.unsubscribe()
    }
  }, [acceptPurchaseApiProvider])

  return (
    <Box sx={{ background: '#000', minHeight: '100vh' }}>
      <MainLayout>
        <AcceptPurchase.AcceptPurchase purchaseDeployment$={acceptPurchaseDeployments[0]}/>
      </MainLayout>
    </Box>
  )
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <CssBaseline />
    <ThemeProvider theme={theme}>
      <DeployedPostProvider>
        <PostApp />
      </DeployedPostProvider>
      <DeployedPurchaseProvider>
        <PurchaseApp />
      </DeployedPurchaseProvider>
      <AcceptPurchase.DeployedAcceptPurchaseProvider>
        <AcceptPurchaseApp />
      </AcceptPurchase.DeployedAcceptPurchaseProvider>
    </ThemeProvider>
  </React.StrictMode>,
)
const networkId = import.meta.env.VITE_NETWORK_ID as NetworkId
setNetworkId(networkId)
// @ts-expect-error - support third-party libraries that require `NODE_ENV`.
globalThis.process = {
  env: {
    NODE_ENV: import.meta.env.MODE, // Map `MODE` to `process.env.NODE_ENV`.
  },
};
