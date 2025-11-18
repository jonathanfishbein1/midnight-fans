import {
  type CircuitContext,
  QueryContext,
  sampleContractAddress,
  constructorContext,
  convert_bigint_to_Uint8Array,
} from "@midnight-ntwrk/compact-runtime"
import {
  Contract,
  type Ledger,
  ledger,
} from "../src/managed/post/contract/index.cjs"
import { type PostPrivateState, witnesses } from "../src/Post"

/**
 * Serves as a testbed to exercise the contract in tests
 */
export class PostSimulator {
  readonly contract: Contract<PostPrivateState>
  circuitContext: CircuitContext<PostPrivateState>

  constructor(secretKey: Uint8Array) {
    this.contract = new Contract<PostPrivateState>(witnesses)
    const {
      currentPrivateState,
      currentContractState,
      currentZswapLocalState,
    } = this.contract.initialState(
      constructorContext({ secretKey }, "0".repeat(64))
      , ''
      , ''
      , ''
    )
    this.circuitContext = {
      currentPrivateState,
      currentZswapLocalState,
      originalState: currentContractState,
      transactionContext: new QueryContext(
        currentContractState.data,
        sampleContractAddress(),
      ),
    }
  }

  /***
   * Switch to a different secret key for a different user
   *
   * TODO: is there a nicer abstraction for testing multi-user dApps?
   */
  public switchUser(secretKey: Uint8Array) {
    this.circuitContext.currentPrivateState = {
      secretKey,
    }
  }

  public getLedger(): Ledger {
    return ledger(this.circuitContext.transactionContext.state)
  }

  public getPrivateState(): PostPrivateState {
    return this.circuitContext.currentPrivateState
  }

}
