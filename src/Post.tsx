import { connectToWallet } from './connectWallet'
import { type ContractAddress } from '@midnight-ntwrk/compact-runtime'
import {
  BehaviorSubject,
  concatMap,
  filter,
  firstValueFrom,
  interval,
  map,
  of,
  take,
  tap,
  throwError,
  timeout,
  catchError,
} from 'rxjs'
import { pipe as fnPipe } from 'fp-ts/function'
import {
  type DAppConnectorAPI,
  type DAppConnectorWalletAPI,
  type ServiceUriConfig,
} from '@midnight-ntwrk/dapp-connector-api'
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider'
// import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider'
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider'
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider'
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider'
import {
  type BalancedTransaction,
  type UnbalancedTransaction,
  createBalancedTx,
} from '@midnight-ntwrk/midnight-js-types'
import { type CoinInfo, Transaction, type TransactionId } from '@midnight-ntwrk/ledger'
import { Transaction as ZswapTransaction } from '@midnight-ntwrk/zswap'
import semver from 'semver'
import { getLedgerNetworkId, getZswapNetworkId } from '@midnight-ntwrk/midnight-js-network-id'
import React, { useCallback, useEffect, useState } from 'react'
import {
  Backdrop,
  CircularProgress,
  Card,
  CardActions,
  CardContent,
  CardHeader,
  IconButton,
  Skeleton,
  Typography,
  TextField,
} from '@mui/material'
import LockIcon from '@mui/icons-material/Lock'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import WriteIcon from '@mui/icons-material/EditNoteOutlined'
import CopyIcon from '@mui/icons-material/ContentPasteOutlined'
import StopIcon from '@mui/icons-material/HighlightOffOutlined'
import { type Observable } from 'rxjs'

import { useContext } from 'react'

import { Tooltip } from '@mui/material'
import BoardAddIcon from '@mui/icons-material/PostAddOutlined'
import CreateBoardIcon from '@mui/icons-material/AddCircleOutlined'

import { type PropsWithChildren, createContext } from 'react'
import { type Logger } from 'pino'


import { type FoundContract } from '@midnight-ntwrk/midnight-js-contracts'
import { type MidnightProviders } from '@midnight-ntwrk/midnight-js-types'
import contractModule from './managed/post/contract/index.cjs'
const { Contract, ledger, pureCircuits } = contractModule
import type { Contract as ContractType } from './managed/post/contract/index.cjs'
import type { Witnesses, Content } from './managed/post/contract/index.cjs'
import { convert_bigint_to_Uint8Array } from '@midnight-ntwrk/compact-runtime'
// import { Contract, ledger, pureCircuits, State } from '../../contract/src/managed/post/contract/index.cjs'
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts'
import { combineLatest, from } from 'rxjs'
import { toHex } from '@midnight-ntwrk/midnight-js-utils'

import { Ledger } from "./managed/post/contract/index.cjs"
import { WitnessContext } from "@midnight-ntwrk/compact-runtime"

export type PostPrivateState = {
}

export const createPostPrivateState = () => ({

})

export const witnesses = {}

const postPrivateStateKey = 'postPrivateState'
type PrivateStateId = typeof postPrivateStateKey

/**
 * The private states consumed throughout the application.
 *
 * @remarks
 * {@link PrivateStates} can be thought of as a type that describes a schema for all
 * private states for all contracts used in the application. Each key represents
 * the type of private state consumed by a particular type of contract.
 * The key is used by the deployed contract when interacting with a private state provider,
 * and the type (i.e., `typeof PrivateStates[K]`) represents the type of private state
 * expected to be returned.
 *
 * Since there is only one contract type for the bulletin board example, we only define a
 * single key/type in the schema.
 *
 * @public
 */
export type PrivateStates = {
  /**
   * Key used to provide the private state for {@link PostContract} deployments.
   */
  readonly postPrivateState: PostPrivateState
}

/**
 * Represents a post contract and its private state.
 *
 * @public
 */
export type PostContract = ContractType<PostPrivateState, Witnesses<PostPrivateState>>

/**
 * The keys of the circuits exported from {@link PostContract}.
 *
 * @public
 */
export type PostCircuitKeys = Exclude<keyof PostContract['impureCircuits'], number | symbol>

/**
 * The providers required by {@link PostContract}.
 *
 * @public
 */
export type PostProviders = MidnightProviders<PostCircuitKeys, PrivateStateId, PostPrivateState>

/** @internal */
const postContractInstance: PostContract = new Contract(witnesses)

/**
 * A {@link PostContract} that has been deployed to the network.
 *
 * @public
 */
export type DeployedPostContract = FoundContract<PostContract>


// TODO: for some reason I needed to include "@midnight-ntwrk/wallet-sdk-address-format": "1.0.0-rc.1", should we bump in to rc-2 ?
/**
 * An API for a deployed bulletin board.
 */
export interface DeployedPostAPI {
  readonly deployedContractAddress: ContractAddress
}

/**
 * Provides an implementation of {@link DeployedPostAPI} by adapting a deployed bulletin board
 * contract.
 *
 * @remarks
 * The `PostPrivateState` is managed at the DApp level by a private state provider. As such, this
 * private state is shared between all instances of {@link PostAPI}, and their underlying deployed
 * contracts. The private state defines a `'secretKey'` property that effectively identifies the current
 * user, and is used to determine if the current user is the owner of the message as the observable
 * contract state changes.
 *
 * In the future, Midnight.js will provide a private state provider that supports private state storage
 * keyed by contract address. This will remove the current workaround of sharing private state across
 * the deployed bulletin board contracts, and allows for a unique secret key to be generated for each bulletin
 * board that the user interacts with.
 */
// TODO: Update PostAPI to use contract level private state storage.
export class PostAPI implements DeployedPostAPI {
  /** @internal */
  private constructor(
    public readonly deployedContract: DeployedPostContract,
    providers: PostProviders,
    private readonly logger?: Logger,
  ) {
    this.deployedContractAddress = deployedContract.deployTxData.public.contractAddress
  }

  /**
   * Gets the address of the current deployed contract.
   */
  readonly deployedContractAddress: ContractAddress

  /**
   * Deploys a new bulletin board contract to the network.
   *
   * @param providers The bulletin board providers.
   * @param logger An optional 'pino' logger to use for logging.
   * @returns A `Promise` that resolves with a {@link PostAPI} instance that manages the newly deployed
   * {@link DeployedPostContract} or rejects with a deployment error.
   */
  static async deploy(providers: PostProviders, args: any, logger?: Logger): Promise<PostAPI> {
    logger?.info('deployContract')
    const [newTitle, newTrailerAddress, newContentAddress] = args
    // EXERCISE 5: FILL IN THE CORRECT ARGUMENTS TO deployContract
    const deployedPostContract = await deployContract<typeof postContractInstance>(providers, {
      args: [newTitle, newTrailerAddress, newContentAddress],
      privateStateId: postPrivateStateKey,
      contract: postContractInstance,
      initialPrivateState: await PostAPI.getPrivateState(providers),
    })

    logger?.trace({
      contractDeployed: {
        finalizedDeployTxData: deployedPostContract.deployTxData.public,
      },
    })

    return new PostAPI(deployedPostContract, providers, logger)
  }

  /**
   * Finds an already deployed bulletin board contract on the network, and joins it.
   *
   * @param providers The bulletin board providers.
   * @param contractAddress The contract address of the deployed bulletin board contract to search for and join.
   * @param logger An optional 'pino' logger to use for logging.
   * @returns A `Promise` that resolves with a {@link PostAPI} instance that manages the joined
   * {@link DeployedPostContract} or rejects with an error.
   */
  static async join(providers: PostProviders, contractAddress: ContractAddress, logger?: Logger): Promise<PostAPI> {
    logger?.info({
      joinContract: {
        contractAddress,
      },
    })

    const deployedPostContract = await findDeployedContract<PostContract>(providers, {
      contractAddress,
      contract: postContractInstance,
      privateStateId: postPrivateStateKey,
      initialPrivateState: await PostAPI.getPrivateState(providers),
    })

    logger?.trace({
      contractJoined: {
        finalizedDeployTxData: deployedPostContract.deployTxData.public,
      },
    })

    return new PostAPI(deployedPostContract, providers, logger)
  }

  private static async getPrivateState(providers: PostProviders): Promise<PostPrivateState> {
    const existingPrivateState = await providers.privateStateProvider.get(postPrivateStateKey)
    return existingPrivateState ?? createPostPrivateState()
  }
}

/**
 * Generates a buffer containing a series of randomly generated bytes.
 *
 * @param length The number of bytes to generate.
 * @returns A `Uint8Array` representing `length` randomly generated bytes.
 */
export const randomBytes = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

/**
 * An in-progress bulletin board deployment.
 */
export interface InProgressPostDeployment {
  readonly status: 'in-progress'
}

/**
 * A deployed bulletin board deployment.
 */
export interface DeployedPostDeployment {
  readonly status: 'deployed'

  /**
   * The {@link DeployedPostAPI} instance when connected to an on network bulletin board contract.
   */
  readonly api: DeployedPostAPI
}

/**
 * A failed bulletin board deployment.
 */
export interface FailedPostDeployment {
  readonly status: 'failed'

  /**
   * The error that caused the deployment to fail.
   */
  readonly error: Error
}

/**
 * A bulletin board deployment.
 */
export type PostDeployment = InProgressPostDeployment | DeployedPostDeployment | FailedPostDeployment

/**
 * Provides access to bulletin board deployments.
 */
export interface DeployedPostAPIProvider {
  /**
   * Gets the observable set of board deployments.
   *
   * @remarks
   * This property represents an observable array of {@link BoardDeployment}, each also an
   * observable. Changes to the array will be emitted as boards are resolved (deployed or joined),
   * while changes to each underlying board can be observed via each item in the array.
   */
  readonly postDeployments$: Observable<Array<Observable<PostDeployment>>>

  /**
   * Joins or deploys a bulletin board contract.
   *
   * @param contractAddress An optional contract address to use when resolving.
   * @returns An observable board deployment.
   *
   * @remarks
   * For a given `contractAddress`, the method will attempt to find and join the identified bulletin board
   * contract otherwise it will attempt to deploy a new one.
   */
  readonly resolve: (title: string, contractAddress?: ContractAddress) => Observable<PostDeployment>
}

/**
 * A {@link DeployedBoardAPIProvider} that manages bulletin board deployments in a browser setting.
 *
 * @remarks
 * {@link BrowserDeployedBoardManager} configures and manages a connection to the Midnight Lace
 * wallet, along with a collection of additional providers that work in a web-browser setting.
 */
export class BrowserDeployedPostManager implements DeployedPostAPIProvider {
  readonly #postDeploymentsSubject: BehaviorSubject<Array<BehaviorSubject<PostDeployment>>>
  #initializedProviders: Promise<PostProviders> | undefined

  /**
   * Initializes a new {@link BrowserDeployedBoardManager} instance.
   *
   * @param logger The `pino` logger to for logging.
   */
  constructor() {
    this.#postDeploymentsSubject = new BehaviorSubject<Array<BehaviorSubject<PostDeployment>>>([])
    this.postDeployments$ = this.#postDeploymentsSubject
  }

  /** @inheritdoc */
  readonly postDeployments$: Observable<Array<Observable<PostDeployment>>>

  /** @inheritdoc */
  resolve(title: string, contractAddress?: ContractAddress): Observable<PostDeployment> {
    const deployments = this.#postDeploymentsSubject.value
    let deployment = deployments.find(
      (deployment) =>
        deployment.value.status === 'deployed' && deployment.value.api.deployedContractAddress === contractAddress,
    )

    if (deployment) {
      return deployment
    }

    deployment = new BehaviorSubject<PostDeployment>({
      status: 'in-progress',
    })

    void this.deployDeployment(deployment, title)

    this.#postDeploymentsSubject.next([...deployments, deployment])

    return deployment
  }

  private getProviders(): Promise<PostProviders> {
    // We use a cached `Promise` to hold the providers. This will:
    //
    // 1. Cache and re-use the providers (including the configured connector API), and
    // 2. Act as a synchronization point if multiple contract deploys or joins run concurrently.
    //    Concurrent calls to `getProviders()` will receive, and ultimately await, the same
    //    `Promise`.
    return this.#initializedProviders ?? (this.#initializedProviders = initializeProviders())
  }

  private async deployDeployment(deployment: BehaviorSubject<PostDeployment>, title: string): Promise<void> {
    try {
      const providers = await this.getProviders()
      const api = await PostAPI.deploy(providers, title)

      deployment.next({
        status: 'deployed',
        api,
      })
    } catch (error: unknown) {
      deployment.next({
        status: 'failed',
        error: error instanceof Error ? error : new Error(String(error)),
      })
    }
  }

}

/** @internal */
const initializeProviders = async (): Promise<PostProviders> => {
  const { wallet, uris } = await connectToWallet()
  const walletState = await wallet.state()
  const zkConfigPath = window.location.origin // '../../../contract/src/managed/post'

  console.log(`Connecting to wallet with network ID: ${getLedgerNetworkId()}`)

  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: 'post-private-state',
    }),
    zkConfigProvider: new FetchZkConfigProvider<PostCircuitKeys>(zkConfigPath, fetch.bind(window)),
    proofProvider: httpClientProofProvider(uris.proverServerUri),
    publicDataProvider: indexerPublicDataProvider(uris.indexerUri, uris.indexerWsUri),
    walletProvider: {
      coinPublicKey: walletState.coinPublicKey,
      encryptionPublicKey: walletState.encryptionPublicKey,
      balanceTx(tx: UnbalancedTransaction, newCoins: CoinInfo[]): Promise<BalancedTransaction> {
        return wallet
          .balanceAndProveTransaction(
            ZswapTransaction.deserialize(tx.serialize(getLedgerNetworkId()), getZswapNetworkId()),
            newCoins,
          )
          .then((zswapTx) => Transaction.deserialize(zswapTx.serialize(getZswapNetworkId()), getLedgerNetworkId()))
          .then(createBalancedTx)
      },
    },
    midnightProvider: {
      submitTx(tx: BalancedTransaction): Promise<TransactionId> {
        return wallet.submitTransaction(tx)
      },
    },
  }
}

/**
 * Encapsulates a deployed boards provider as a context object.
 */
export const DeployedPostContext = createContext<DeployedPostAPIProvider | undefined>(undefined)

/**
 * The props required by the {@link DeployedBoardProvider} component.
 */
export type DeployedPostProviderProps = PropsWithChildren<{
}>

/**
 * A React component that sets a new {@link BrowserDeployedBoardManager} object as the currently
 * in-scope deployed board provider.
 */
export const DeployedPostProvider: React.FC<Readonly<DeployedPostProviderProps>> = ({ children }) => (
  <DeployedPostContext.Provider value={new BrowserDeployedPostManager}>
    {children}
  </DeployedPostContext.Provider>
)

/** The props required by the {@link Board} component. */
export interface BoardProps {
  /** The observable bulletin post deployment. */
  postDeployment$?: Observable<PostDeployment>
}

/**
 * Provides the UI for a deployed bulletin post contract allowing messages to be posted or removed
 * following the rules enforced by the underlying Compact contract.
 *
 * @remarks
 * With no `postDeployment$` observable, the component will render a UI that allows the user to create
 * or join bulletin posts. It requires a `<DeployedBoardProvider />` to be in scope in order to manage
 * these additional posts. It does this by invoking the `resolve(...)` method on the currently in-
 * scope `DeployedBoardContext`.
 *
 * When a `postDeployment$` observable is received, the component begins by rendering a skeletal view of
 * itself, along with a loading background. It does this until the post deployment receives a
 * `DeployedBBoardAPI` instance, upon which it will then subscribe to its `state$` observable in order
 * to start receiving the changes in the bulletin post state (i.e., when a user posts a new message).
 */
export const Post: React.FC<Readonly<BoardProps>> = ({ postDeployment$ }) => {
  const postApiProvider: any = useContext(DeployedPostContext)
  const [postDeployment, setBoardDeployment] = useState<PostDeployment>()
  const [deployedBoardAPI, setDeployedBoardAPI] = useState<DeployedPostAPI>()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [messagePrompt, setMessagePrompt] = useState<string>()
  const [isWorking, setIsWorking] = useState(!!postDeployment$)
  const title = 'Check out me playing with me Cat'
  // Two simple callbacks that call `resolve(...)` to either deploy or join a bulletin post
  // contract. Since the `DeployedBoardContext` will create a new post and update the UI, we
  // don't have to do anything further once we've called `resolve`.
  const onCreateBoard = useCallback(() => postApiProvider.resolve(title), [postApiProvider])

  const onCopyContractAddress = useCallback(async () => {
    if (deployedBoardAPI) {
      await navigator.clipboard.writeText(deployedBoardAPI.deployedContractAddress)
    }
  }, [deployedBoardAPI])

  // Subscribes to the `postDeployment$` observable so that we can receive updates on the deployment.
  useEffect(() => {
    if (!postDeployment$) {
      return
    }

    const subscription = postDeployment$.subscribe(setBoardDeployment)

    return () => {
      subscription.unsubscribe()
    }
  }, [postDeployment$])

  // Subscribes to the `state$` observable on a `DeployedBBoardAPI` if we receive one, allowing the
  // component to receive updates to the change in contract state otherwise we update the UI to
  // reflect the error was received instead.
  useEffect(() => {
    if (!postDeployment) {
      return
    }
    if (postDeployment.status === 'in-progress') {
      return
    }

    setIsWorking(false)

    if (postDeployment.status === 'failed') {
      setErrorMessage(
        postDeployment.error.message.length ? postDeployment.error.message : 'Encountered an unexpected error.',
      )
      return
    }

    // We need the post API as well as subscribing to its `state$` observable, so that we can invoke
    // the `post` and `takeDown` methods later.
    setDeployedBoardAPI(postDeployment.api)
  }, [postDeployment, setIsWorking, setErrorMessage, setDeployedBoardAPI])

  return (
    <Card sx={{ position: 'relative', width: 275, height: 300, minWidth: 275, minHeight: 300 }} color="primary">
      {!postDeployment$ && (
        <React.Fragment>
          <CardContent>
            <Typography align="center" variant="h1" color="primary.dark">
              <BoardAddIcon fontSize="large" />
            </Typography>
            <Typography data-testid="board-posted-message" align="center" variant="body2" color="primary.dark">
              Create a new Post
            </Typography>
          </CardContent>
          <CardActions disableSpacing sx={{ justifyContent: 'center' }}>
            <Tooltip title="Create a new board">
              <IconButton data-testid="board-deploy-btn" onClick={onCreateBoard}>
                <CreateBoardIcon />
              </IconButton>
            </Tooltip>
          </CardActions>
        </React.Fragment>
      )}

      {postDeployment$ && (
        <React.Fragment>
          <Backdrop
            sx={{ position: 'absolute', color: '#fff', zIndex: (theme) => theme.zIndex.drawer + 1 }}
            open={isWorking}
          >
            <CircularProgress data-testid="post-working-indicator" />
          </Backdrop>
          <Backdrop
            sx={{ position: 'absolute', color: '#ff0000', zIndex: (theme) => theme.zIndex.drawer + 1 }}
            open={!!errorMessage}
          >
            <StopIcon fontSize="large" />
            <Typography component="div" data-testid="post-error-message">
              {errorMessage}
            </Typography>
          </Backdrop>
          <CardHeader
            titleTypographyProps={{ color: 'primary' }}
            title={(deployedBoardAPI?.deployedContractAddress) ?? 'Loading...'}
            action={
              deployedBoardAPI?.deployedContractAddress ? (
                <IconButton title="Copy contract address" onClick={onCopyContractAddress}>
                  <CopyIcon fontSize="small" />
                </IconButton>
              ) : (
                <Skeleton variant="circular" width={20} height={20} />
              )
            }
          />
        </React.Fragment>
      )}
    </Card>
  )
}
