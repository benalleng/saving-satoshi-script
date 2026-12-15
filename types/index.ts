import * as Interfaces from './interfaces'

export * from './enums'
export * from './interfaces'

export type TabData = {
  id: string
  text: string
  disabled?: boolean
}

export type T = Array<Interfaces.Token>

export type ScriptType = Array<string | boolean | number | null>

export type MainState = Interfaces.State[]

export type StackType = Array<string | boolean | number | null>

export type SuccessNumbers = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type StackItem = StackType[number]

// Result shape returned by opcode handlers in OpFunctions
export type OpResult = {
  value: StackItem
  error?: string | null
}

// Constant opcodes (OP_1, OP_NOP, ...) return a raw value; the rest return
// an OpResult. Handlers take varying arguments depending on token type.
export type OpFunction = (
  ...args: unknown[]
) => OpResult | StackItem | undefined
