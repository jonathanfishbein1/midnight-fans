import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { connectToWallet } from './connectWallet'
import { type FoundContract } from '@midnight-ntwrk/midnight-js-contracts'
import { type MidnightProviders } from '@midnight-ntwrk/midnight-js-types'
import contractModule from './managed/purchase/contract/index.cjs'
const { Contract, ledger, pureCircuits } = contractModule
import type { Contract as ContractType } from './managed/purchase/contract/index.cjs'
import type { Witnesses } from './managed/purchase/contract/index.cjs'
import { type ContractAddress, convert_bigint_to_Uint8Array, dummyContractAddress } from '@midnight-ntwrk/compact-runtime'
// import { Contract, ledger, pureCircuits, State } from '../../contract/src/managed/purchase/contract/index.cjs'
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts'
import { combineLatest, from } from 'rxjs'
import { toHex } from '@midnight-ntwrk/midnight-js-utils'
import { encodeContractAddress } from '@midnight-ntwrk/ledger'
import { pki } from 'node-forge'
import {
  BehaviorSubject,
  type Observable,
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
import { type Logger } from 'pino'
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
import { useContext } from 'react'
import { Tooltip } from '@mui/material'
import BoardAddIcon from '@mui/icons-material/PostAddOutlined'
import CreateBoardIcon from '@mui/icons-material/AddCircleOutlined'

import { type PropsWithChildren, createContext } from 'react'

import { Ledger } from "./managed/purchase/contract/index.cjs"
import { WitnessContext } from "@midnight-ntwrk/compact-runtime"
import { randomInt } from 'crypto'

export type PurchasePrivateState = {
  readonly userAge: bigint
}

export const createPurchasePrivateState = (userAge: bigint) => ({
  userAge,
})
export const witnesses = {
  userAge: ({
    privateState,
  }: WitnessContext<Ledger, PurchasePrivateState>): [
      PurchasePrivateState,
      bigint,
    ] => [privateState, privateState.userAge],
}


const purchasePrivateStateKey = 'purchasePrivateState'
type PrivateStateId = typeof purchasePrivateStateKey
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
   * Key used to provide the private state for {@link PurchaseContract} deployments.
   */
  readonly purchasePrivateState: PurchasePrivateState
}

/**
 * Represents a bulletin board contract and its private state.
 *
 * @public
 */
export type PurchaseContract = ContractType<PurchasePrivateState, Witnesses<PurchasePrivateState>>

/**
 * The keys of the circuits exported from {@link PurchaseContract}.
 *
 * @public
 */
export type PurchaseCircuitKeys = Exclude<keyof PurchaseContract['impureCircuits'], number | symbol>

/**
 * The providers required by {@link PurchaseContract}.
 *
 * @public
 */
export type PurchaseProviders = MidnightProviders<PurchaseCircuitKeys, PrivateStateId, PurchasePrivateState>

/** @internal */
const purchaseContractInstance: PurchaseContract = new Contract(witnesses)

/**
 * A {@link PurchaseContract} that has been deployed to the network.
 *
 * @public
 */
export type DeployedPurchaseContract = FoundContract<PurchaseContract>

export type PurchaseDerivedState = {
  readonly encryptionPublicKey: string
  readonly postContractAddress: { bytes: Uint8Array<ArrayBufferLike> }
  cipherText: string
}

// TODO: for some reason I needed to include "@midnight-ntwrk/wallet-sdk-address-format": "1.0.0-rc.1", should we bump in to rc-2 ?
/**
 * An API for a deployed bulletin board.
 */
export interface DeployedPurchaseAPI {
  readonly deployedContractAddress: ContractAddress
  readonly state$: Observable<PurchaseDerivedState>
  encryptData: (newCipherText: string) => Promise<void>
}

/**
 * Provides an implementation of {@link DeployedPurchaseAPI} by adapting a deployed bulletin board
 * contract.
 *
 * @remarks
 * The `PurchasePrivateState` is managed at the DApp level by a private state provider. As such, this
 * private state is shared between all instances of {@link PurchaseAPI}, and their underlying deployed
 * contracts. The private state defines a `'secretKey'` property that effectively identifies the current
 * user, and is used to determine if the current user is the owner of the message as the observable
 * contract state changes.
 *
 * In the future, Midnight.js will provide a private state provider that supports private state storage
 * keyed by contract address. This will remove the current workaround of sharing private state across
 * the deployed bulletin board contracts, and allows for a unique secret key to be generated for each bulletin
 * board that the user interacts with.
 */
// TODO: Update PurchaseAPI to use contract level private state storage.
export class PurchaseAPI implements DeployedPurchaseAPI {
  /** @internal */
  private constructor(
    public readonly deployedContract: DeployedPurchaseContract,
    providers: PurchaseProviders,
    private readonly logger?: Logger,
  ) {
    this.deployedContractAddress = deployedContract.deployTxData.public.contractAddress
    this.state$ = combineLatest(
      [providers.publicDataProvider.contractStateObservable(this.deployedContractAddress, { type: 'latest' }).pipe(
        map((contractState) => ledger(contractState.data))

      )
      ],
      ledgerState => ledgerState
    )
  }

  /**
   * Gets the address of the current deployed contract.
   */
  readonly deployedContractAddress: ContractAddress

  readonly state$: Observable<PurchaseDerivedState>
  async encryptData(cipherText: string): Promise<void> {
    const txData = await this.deployedContract.callTx.encryptData(cipherText);
  }
  /**
   * Gets an observable stream of state changes based on the current public (ledger),
   * and private state data.
   */

  /**
   * Deploys a new bulletin board contract to the network.
   *
   * @param providers The bulletin board providers.
   * @param logger An optional 'pino' logger to use for logging.
   * @returns A `Promise` that resolves with a {@link PurchaseAPI} instance that manages the newly deployed
   * {@link DeployedPurchaseContract} or rejects with a deployment error.
   */
  static async deploy(
    providers: PurchaseProviders
    , postContractAddress: ContractAddress, encryptionKey: string): Promise<PurchaseAPI> {
    // EXERCISE 5: FILL IN THE CORRECT ARGUMENTS TO deployContract
    console.log('hererererere')
    console.log('postContractAddress in purchase-api.ts', postContractAddress)
    const deployedPurchaseContract = await deployContract<typeof purchaseContractInstance>(providers, {
      args: [{ bytes: encodeContractAddress(postContractAddress) }, encryptionKey],
      privateStateId: purchasePrivateStateKey,
      contract: purchaseContractInstance,
      initialPrivateState: await PurchaseAPI.getPrivateState(providers),
    })
    console.log('here')
    console.log('deployedPurchaseContract ', deployedPurchaseContract)
    return new PurchaseAPI(deployedPurchaseContract, providers)
  }

  private static async getPrivateState(providers: PurchaseProviders): Promise<PurchasePrivateState> {
    const existingPrivateState = await providers.privateStateProvider.get(purchasePrivateStateKey)
    return existingPrivateState ?? createPurchasePrivateState(32n)
  }
}

/**
 * An in-progress bulletin board deployment.
 */
export interface InProgressPurchaseDeployment {
  readonly status: 'in-progress'
}

/**
 * A deployed bulletin board deployment.
 */
export interface DeployedPurchaseDeployment {
  readonly status: 'deployed'

  /**
   * The {@link DeployedPurchaseAPI} instance when connected to an on network bulletin board contract.
   */
  readonly api: DeployedPurchaseAPI
}

/**
 * A failed bulletin board deployment.
 */
export interface FailedPurchaseDeployment {
  readonly status: 'failed'

  /**
   * The error that caused the deployment to fail.
   */
  readonly error: Error
}

/**
 * A bulletin board deployment.
 */
export type PurchaseDeployment = InProgressPurchaseDeployment | DeployedPurchaseDeployment | FailedPurchaseDeployment

/**
 * Provides access to bulletin board deployments.
 */
export interface DeployedPurchaseAPIProvider {
  /**
   * Gets the observable set of board deployments.
   *
   * @remarks
   * This property represents an observable array of {@link BoardDeployment}, each also an
   * observable. Changes to the array will be emitted as boards are resolved (deployed or joined),
   * while changes to each underlying board can be observed via each item in the array.
   */
  readonly purchaseDeployments$: Observable<Array<Observable<PurchaseDeployment>>>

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
  readonly resolve: (purchaseContractAddress: ContractAddress, postContractAddress: ContractAddress
    , encryptionKey: string) => Observable<PurchaseDeployment>
}

/**
 * A {@link DeployedBoardAPIProvider} that manages bulletin board deployments in a browser setting.
 *
 * @remarks
 * {@link BrowserDeployedBoardManager} configures and manages a connection to the Midnight Lace
 * wallet, along with a collection of additional providers that work in a web-browser setting.
 */
export class BrowserDeployedPurchaseManager implements DeployedPurchaseAPIProvider {
  readonly #purchaseDeploymentsSubject: BehaviorSubject<Array<BehaviorSubject<PurchaseDeployment>>>
  #initializedProviders: Promise<PurchaseProviders> | undefined

  /**
   * Initializes a new {@link BrowserDeployedBoardManager} instance.
   *
   * @param logger The `pino` logger to for logging.
   */
  constructor() {
    this.#purchaseDeploymentsSubject = new BehaviorSubject<Array<BehaviorSubject<PurchaseDeployment>>>([])
    this.purchaseDeployments$ = this.#purchaseDeploymentsSubject
  }

  /** @inheritdoc */
  readonly purchaseDeployments$: Observable<Array<Observable<PurchaseDeployment>>>

  /** @inheritdoc */
  resolve(
    purchaseContractAddress: ContractAddress
    , postContractAddress: ContractAddress, encryptionKey: string): Observable<PurchaseDeployment> {
    console.log('postContractAddress in BrowserDeployedPurchaseManger.ts ', postContractAddress)
    console.log(postContractAddress)
    const deployments = this.#purchaseDeploymentsSubject.value
    let deployment = deployments.find(
      (deployment) =>
        deployment.value.status === 'deployed' && deployment.value.api.deployedContractAddress === purchaseContractAddress,
    )

    if (deployment) {
      return deployment
    }

    deployment = new BehaviorSubject<PurchaseDeployment>({
      status: 'in-progress',
    })

    void this.deployDeployment(deployment, postContractAddress, encryptionKey)

    this.#purchaseDeploymentsSubject.next([...deployments, deployment])

    return deployment
  }

  private getProviders(): Promise<PurchaseProviders> {
    // We use a cached `Promise` to hold the providers. This will:
    //
    // 1. Cache and re-use the providers (including the configured connector API), and
    // 2. Act as a synchronization point if multiple contract deploys or joins run concurrently.
    //    Concurrent calls to `getProviders()` will receive, and ultimately await, the same
    //    `Promise`.
    return this.#initializedProviders ?? (this.#initializedProviders = initializeProviders())
  }

  private async deployDeployment(deployment: BehaviorSubject<PurchaseDeployment>, postContractAddress: ContractAddress, encryptionKey: string): Promise<void> {
    try {
      const providers = await this.getProviders()
      const api = await PurchaseAPI.deploy(providers, postContractAddress, encryptionKey)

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
const initializeProviders = async (): Promise<PurchaseProviders> => {
  const { wallet, uris } = await connectToWallet()
  const walletState = await wallet.state()
  const zkConfigPath = window.location.origin // '../../../contract/src/managed/purchase'

  console.log(`Connecting to wallet with network ID: ${getLedgerNetworkId()}`)

  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: 'purchase-private-state',
    }),
    zkConfigProvider: new FetchZkConfigProvider<PurchaseCircuitKeys>(zkConfigPath, fetch.bind(window)),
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
export const DeployedPurchaseContext = createContext<DeployedPurchaseAPIProvider | undefined>(undefined)

/**
 * The props required by the {@link DeployedPurchaseProvider} component.
 */
export type DeployedPurchaseProviderProps = PropsWithChildren<{
}>

/**
 * A React component that sets a new {@link BrowserDeployedPurchaseManager} object as the currently
 * in-scope deployed board provider.
 */
export const DeployedPurchaseProvider: React.FC<Readonly<DeployedPurchaseProviderProps>> = ({ children }) => (
  <DeployedPurchaseContext.Provider value={new BrowserDeployedPurchaseManager()}>
    {children}
  </DeployedPurchaseContext.Provider>
)

/** The props required by the {@link Board} component. */
export interface PurchaseProps {
  /** The observable bulletin purchase deployment. */
  purchaseDeployment$?: Observable<PurchaseDeployment>
}
export interface TextPromptDialogProps {
  /** The prompt to display to the user. */
  prompt: string
  /** `true` to render the dialog opened otherwise closed. */
  isOpen: boolean
  /** A callback that will be called if the user cancels the dialog. */
  onCancel: () => void
  /** A callback that will be called when the user submits their inputted data. */
  onSubmit: (text: string) => void
}

/**
 * A simple modal dialog that prompts the user for a single piece of textual data.
 */
export const TextPromptDialog: React.FC<Readonly<TextPromptDialogProps>> = ({ prompt, isOpen, onCancel, onSubmit }) => {
  const [text, setText] = useState<string>('')

  return (
    <Dialog open={isOpen} onClose={onCancel} fullWidth maxWidth="sm">
      <DialogTitle>
        <Typography variant="body1" color="black" data-testid="textprompt-dialog-title">
          {prompt}
        </Typography>
      </DialogTitle>
      <DialogContent>
        <TextField
          id="text-prompt"
          variant="outlined"
          focused
          fullWidth
          size="small"
          color="primary"
          autoComplete="off"
          inputProps={{ style: { color: 'black' } }}
          onChange={(e) => {
            setText(e.target.value)
          }}
          // eslint-disable-next-line @typescript-eslint/no-unsafe-return,@typescript-eslint/no-unsafe-member-access
          inputRef={(input) => input?.focus()}
          data-testid="textprompt-dialog-text-prompt"
        />
      </DialogContent>

      <DialogActions>
        <Button variant="contained" data-testid="textprompt-dialog-cancel-btn" disableElevation onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="contained"
          data-testid="textprompt-dialog-ok-btn"
          disabled={!text.length}
          disableElevation
          onClick={() => {
            onSubmit(text)
          }}
          type="submit"
        >
          OK
        </Button>
      </DialogActions>
    </Dialog>
  )
}
/**
 * Provides the UI for a deployed bulletin purchase contract allowing messages to be posted or removed
 * following the rules enforced by the underlying Compact contract.
 *
 * @remarks
 * With no `purchaseDeployment$` observable, the component will render a UI that allows the user to create
 * or join bulletin purchases. It requires a `<DeployedBoardProvider />` to be in scope in order to manage
 * these additional purchases. It does this by invoking the `resolve(...)` method on the currently in-
 * scope `DeployedBoardContext`.
 *
 * When a `purchaseDeployment$` observable is received, the component begins by rendering a skeletal view of
 * itself, along with a loading background. It does this until the purchase deployment receives a
 * `DeployedBBoardAPI` instance, upon which it will then subscribe to its `state$` observable in order
 * to start receiving the changes in the bulletin purchase state (i.e., when a user posts a new message).
 */
export const Purchase: React.FC<Readonly<PurchaseProps>> = ({ purchaseDeployment$ }) => {
  const purchaseApiProvider: any = useContext(DeployedPurchaseContext)
  const [purchaseDeployment, setBoardDeployment] = useState<PurchaseDeployment>()
  const [deployedBoardAPI, setDeployedBoardAPI] = useState<DeployedPurchaseAPI>()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [publicKey, setPublicKey] = useState<string>()
  const [privateKey, setPrivateKey] = useState<string>()
  const [decryptedPassword, setDecryptedPassword] = useState<string>()
  const [purchaseState, setPurchaseState] = useState<PurchaseDerivedState>()
  const [isWorking, setIsWorking] = useState(!!purchaseDeployment$)
  const [textPromptOpen, setTextPromptOpen] = useState(false)
  const [postContractAddress, setPostContractAddress] = useState('')
  // Two simple callbacks that call `resolve(...)` to either deploy or join a bulletin purchase
  // contract. Since the `DeployedBoardContext` will create a new purchase and update the UI, we
  // don't have to do anything further once we've called `resolve`.
  const onCreateBoard = useCallback(() => {
    console.log('postContractAddress ', postContractAddress)
    console.log('publicKey ', publicKey)
    purchaseApiProvider.resolve('', postContractAddress, publicKey)
  }, [
    purchaseApiProvider
    , postContractAddress
    , publicKey])

  const onCopyContractAddress = useCallback(async () => {
    if (deployedBoardAPI) {
      await navigator.clipboard.writeText(deployedBoardAPI.deployedContractAddress)
    }
  }, [deployedBoardAPI])

  // Subscribes to the `purchaseDeployment$` observable so that we can receive updates on the deployment.
  useEffect(() => {
    if (!purchaseDeployment$) {
      return
    }

    const subscription = purchaseDeployment$.subscribe(setBoardDeployment)

    return () => {
      subscription.unsubscribe()
    }
  }, [purchaseDeployment$])



  useEffect(() => {

    const keypair = pki.rsa.generateKeyPair({ bits: 2048 })

    const publicPem = pki.publicKeyToPem(keypair.publicKey)
    const privatePem = pki.privateKeyToPem(keypair.privateKey)

    console.log('PUBLIC KEY:\n', publicPem)
    console.log('PRIVATE KEY:\n', privatePem)
    setIsWorking(false)
    setPublicKey(publicPem)
    setPrivateKey(privatePem)

  }, [])

  // Subscribes to the `state$` observable on a `DeployedBBoardAPI` if we receive one, allowing the
  // component to receive updates to the change in contract state otherwise we update the UI to
  // reflect the error was received instead.
  useEffect(() => {
    if (!purchaseDeployment) {
      return
    }
    if (purchaseDeployment.status === 'in-progress') {
      return
    }

    if (purchaseState?.cipherText) {
      const privateKeyObj = pki.privateKeyFromPem(privateKey as string)
      const password = privateKeyObj.decrypt(purchaseState?.cipherText as string, 'RSA-OAEP')
      console.log('password ', password)
      setDecryptedPassword(password)
      console.log('decryptedPassword ', decryptedPassword)
    }
    if (purchaseDeployment.status === 'failed') {
      setErrorMessage(
        purchaseDeployment.error.message.length ? purchaseDeployment.error.message : 'Encountered an unexpected error.',
      )
      return
    }
    // We need the purchase API as well as subscribing to its `state$` observable, so that we can invoke
    // the `post` and `takeDown` methods later.
    setDeployedBoardAPI(purchaseDeployment.api)
    const subscription = purchaseDeployment.api.state$.subscribe(setPurchaseState)
    return () => {
      subscription.unsubscribe()
    }
  }, [purchaseDeployment, setIsWorking, setErrorMessage, setDecryptedPassword, purchaseState, decryptedPassword])

  return (
    <Card sx={{ position: 'relative', width: 275, height: 500, minWidth: 275, minHeight: 300 }} color="primary">
      {!purchaseDeployment$ && (
        <React.Fragment>
          <CardContent>
            <Typography align="center" variant="h1" color="primary.dark">
              <BoardAddIcon fontSize="large" />
            </Typography>
            <Typography data-testid="board-posted-message" align="center" variant="body2" color="primary.dark">
              Create a new Purchase
            </Typography>
          </CardContent>
          <CardContent>
            {(
              <TextField
                id="message-prompt"
                data-testid="post-message-prompt"
                variant="outlined"
                focused
                fullWidth
                multiline
                minRows={6}
                maxRows={6}
                placeholder='Post contract address'
                size="small"
                color="primary"
                inputProps={{ style: { color: 'black' } }}
                onChange={(e) => {
                  setPostContractAddress(e.target.value)
                }}
              />
            )}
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

      {purchaseDeployment$ && (
        <React.Fragment>
          <Backdrop
            sx={{ position: 'absolute', color: '#fff', zIndex: (theme) => theme.zIndex.drawer + 1 }}
            open={isWorking}
          >
            <CircularProgress data-testid="purchase-working-indicator" />
          </Backdrop>
          <Backdrop
            sx={{ position: 'absolute', color: '#ff0000', zIndex: (theme) => theme.zIndex.drawer + 1 }}
            open={!!errorMessage}
          >
            <StopIcon fontSize="large" />
            <Typography component="div" data-testid="purchase-error-message">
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
          <CardContent>
            {purchaseState?.encryptionPublicKey}
            {purchaseState?.postContractAddress.bytes}
            {purchaseState?.cipherText}
            {decryptedPassword}
          </CardContent>
        </React.Fragment>
      )}
    </Card>
  )
}
