import {
  type CircuitContext,
  QueryContext,
  sampleContractAddress,
  constructorContext,
  convert_bigint_to_Uint8Array
  , encodeContractAddress,
  dummyContractAddress
} from "@midnight-ntwrk/compact-runtime"
import {
  Contract,
  type Ledger,
  ledger,
} from "../src/managed/purchase/contract/index.cjs"
import { type PurchasePrivateState, witnesses } from "../src/Purchase"

/**
 * Serves as a testbed to exercise the contract in tests
 */
export class PurchaseSimulator {
  readonly contract: Contract<PurchasePrivateState>
  circuitContext: CircuitContext<PurchasePrivateState>

  constructor(userAge: bigint) {
    this.contract = new Contract<PurchasePrivateState>(witnesses)
    const {
      currentPrivateState,
      currentContractState,
      currentZswapLocalState,
    } = this.contract.initialState(
      constructorContext({ userAge }, "0".repeat(64))
      , ({ bytes: encodeContractAddress(dummyContractAddress()) })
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

  public encryptData(password: string): Ledger {
    // Update the current context to be the result of executing the circuit.
    this.circuitContext = this.contract.impureCircuits.encryptData(
      this.circuitContext,
      password,
    ).context
    return ledger(this.circuitContext.transactionContext.state)
  }

  public getLedger(): Ledger {
    return ledger(this.circuitContext.transactionContext.state)
  }

  public getPrivateState(): PurchasePrivateState {
    return this.circuitContext.currentPrivateState
  }

}
