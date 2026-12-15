import { OpFunction, OpResult, StackItem, StackType, T } from 'types'
import crypto from 'crypto'

// Stack items that aren't numbers, hex, or one of the symbolic SIG/PUBKEY
// labels are rejected
export const unRecognizedDataTypeRegex =
  /^(?!-?\d+$)(?!HASH256)(?!SIG)(?!PUBKEY)(?!SHRINCS_SIG)(?!SHRINCS_PUBKEY)(?!\b[A-F0-9]+\b).*/

// Opcodes not usable on Bitcoin today. Hidden from the palette and rejected
// by the executor unless experimental opcodes are enabled.
export const EXPERIMENTAL_OPCODES: string[] = ['OP_CAT', 'OP_CHECKSHRINCS']

const MAX_SCRIPT_NUM = 2147483647 // 4-byte CScriptNum

const fail = (error: string): OpResult => ({ value: null, error })
const ok = (value: StackItem = null): OpResult => ({ value, error: null })

const requireItems = (op: string, stack: StackType, n: number) =>
  stack.length < n
    ? fail(`${op} requires ${n} item${n > 1 ? 's' : ''} on the stack`)
    : null

const isTruthy = (item: StackItem | undefined) =>
  !!item && ![0, '0', false, 'false'].includes(item)

// Interpret a stack item as a script number (booleans map to 1/0)
const toScriptNum = (item: StackItem | undefined): number | null => {
  if (typeof item === 'boolean') return item ? 1 : 0
  if (item === null || item === undefined || item === '') return 0
  const n = Number(item)
  return Number.isInteger(n) && Math.abs(n) <= MAX_SCRIPT_NUM ? n : null
}

// Pop `count` script numbers; returned in push order (deepest first)
const popNums = (
  op: string,
  stack: StackType,
  count: number
): number[] | OpResult => {
  const missing = requireItems(op, stack, count)
  if (missing) return missing
  const items = stack.splice(stack.length - count, count)
  const nums = items.map(toScriptNum)
  const badIndex = nums.findIndex((n) => n === null)
  if (badIndex !== -1) {
    return fail(
      `${op} requires 4-byte integers, got: ${String(items[badIndex])}`
    )
  }
  return nums as number[]
}

const unaryNumOp =
  (op: string, fn: (a: number) => number) => (stack: StackType) => {
    if (!stack) return null
    const nums = popNums(op, stack, 1)
    if (!Array.isArray(nums)) return nums
    return ok(fn(nums[0]))
  }

const binaryNumOp =
  (op: string, fn: (a: number, b: number) => number) => (stack: StackType) => {
    if (!stack) return null
    const nums = popNums(op, stack, 2)
    if (!Array.isArray(nums)) return nums
    return ok(fn(nums[0], nums[1]))
  }

// Shared by OP_IF / OP_NOTIF
const beginConditional = (
  op: string,
  stack: StackType,
  conditionalState: Array<boolean>,
  negate: number,
  invert: boolean
) => {
  // If we are already in a non-executing path (negate is non-zero),
  // continue not executing. Otherwise, execute this opcode by reading
  // the value on the stack.
  let value = false
  if (!negate) {
    if (!stack) return null
    if (stack.length < 1) {
      return fail(`${op} requires 1 item on the stack`)
    }
    const item = stack.pop()
    value = invert ? !isTruthy(item) : isTruthy(item)
  }
  // Start a new branch in the state.
  // Even if we are not executing there should still be an ELSE/ENDIF
  // later in the script for closure.
  conditionalState.push(value)
  // We only execute opcodes when this.negate === 0 So every time we start
  // another IF(false) we get "further away" from executing code.
  if (!value) {
    negate++
  }
  return { value: negate, error: null }
}

const getLabel = (label: string, data: StackItem | undefined) => {
  if (!data) return null
  const match = new RegExp(`^${label}\\((.+?)\\)$`).exec(String(data))
  return match ? match[1].toUpperCase() : null
}

// Symbolic signature check: SIG(x) is valid for PUBKEY(x)
const symbolicSigMatches = (
  sigLabel: string,
  keyLabel: string,
  sig: StackItem | undefined,
  key: StackItem | undefined
) => {
  const sigValue = getLabel(sigLabel, sig)
  return sigValue !== null && sigValue === getLabel(keyLabel, key)
}

const getKey = (keyData) => {
  if (!keyData) {
    return {
      value: null,
      error: 'Missing key',
    }
  }
  const keyMatch = /^PUBKEY\((.*?)\)$/.exec(keyData)
  if (!keyMatch || keyMatch.length !== 2) {
    return {
      value: null,
      error: `Invalid public key: ${keyData}`,
    }
  }
  return {
    value: keyMatch[1],
    error: null,
  }
}

const getSig = (sigData) => {
  if (!sigData) {
    return {
      value: null,
      error: 'Missing sig',
    }
  }
  const sigMatch = /^SIG\((.*?)\)$/.exec(sigData)
  if (!sigMatch || sigMatch.length !== 2) {
    return {
      value: null,
      error: `Invalid signature: ${sigData}`,
    }
  }
  return {
    value: sigMatch[1],
    error: null,
  }
}

export const opFunctions: { [key: string]: OpFunction } = {
  INITIAL_STACK: (stack: StackType) => {
    if (!stack) return null
    if (
      stack?.some(
        (item) => !!item && unRecognizedDataTypeRegex.test(item.toString())
      )
    ) {
      return {
        value: null,
        error: `INITIAL_STACK: unrecognized data type: ${stack
          .join(' ')
          .match(unRecognizedDataTypeRegex)}`,
      }
    }
    return {
      value: null,
      error: null,
    }
  },
  OP_0: () => 0,
  OP_FALSE: () => 0,
  OP_1NEGATE: () => -1,
  OP_1: () => 1,
  OP_TRUE: () => 1,
  OP_2: () => 2,
  OP_3: () => 3,
  OP_4: () => 4,
  OP_5: () => 5,
  OP_6: () => 6,
  OP_7: () => 7,
  OP_8: () => 8,
  OP_9: () => 9,
  OP_10: () => 10,
  OP_11: () => 11,
  OP_12: () => 12,
  OP_13: () => 13,
  OP_14: () => 14,
  OP_15: () => 15,
  OP_16: () => 16,
  OP_NOP: () => null,
  OP_ADD: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 2) {
      return {
        value: null,
        error: 'OP_ADD requires 2 items on the stack',
      }
    }
    const a = Number(stack.pop())
    const b = Number(stack.pop())
    if (
      typeof (a + b) !== 'number' ||
      isNaN(a + b) ||
      !Number.isInteger(a) ||
      !Number.isInteger(b)
    ) {
      return {
        value: null,
        error: 'OP_ADD requires 2 integers to add together',
      }
    }
    if (a == 0 && b == 0) {
      return {
        value: 0,
        error: null,
      }
    }
    return {
      value: Number(a + b),
      error: null,
    }
  },
  OP_PUSH: (stack: StackType, tokens: T, index: number) => {
    if (!stack) return null
    if (!tokens[index + 1]?.value) {
      return {
        value: null,
        error: 'OP_PUSH: needs a value to push to the stack',
      }
    }
    if (unRecognizedDataTypeRegex.test(tokens[index + 1].value)) {
      return {
        value: null,
        error: 'OP_PUSH: unrecognized data type',
      }
    }
    return { value: tokens[index + 1].value, error: null }
  },
  OP_CHECKSEQUENCEVERIFY: (
    stack: StackType,
    height: number,
    nSequenceTime: number
  ) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_CHECKSEQUENCEVERIFY: requires 1 item on the stack',
      }
    }
    if (isNaN(nSequenceTime)) {
      return {
        value: null,
        error: 'OP_CHECKSEQUENCEVERIFY: nSequence should be a valid number',
      }
    }
    const a = parseInt(stack[stack?.length - 1] as string)
    const nSequence = nSequenceTime
    if (a > nSequence) {
      return {
        value: null,
        error: 'OP_CHECKSEQUENCEVERIFY: transaction is not valid yet',
      }
    }
    return { value: null, error: null }
  },
  OP_CHECKLOCKTIMEVERIFY: (stack: StackType, height: number) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_CHECKLOCKTIMEVERIFY: requires 1 item on the stack',
      }
    }
    if (isNaN(height)) {
      return {
        value: null,
        error: 'OP_CHECKLOCKTIMEVERIFY: height should be a valid number',
      }
    }
    const a = parseInt(stack[stack?.length - 1] as string)
    const nLocktime = height
    if (a > nLocktime) {
      return {
        value: null,
        error: 'OP_CHECKLOCKTIMEVERIFY: transaction is not valid yet',
      }
    }
    return { value: null, error: null }
  },

  OP_IF(stack: StackType, conditionalState: Array<boolean>, negate: number) {
    return beginConditional('OP_IF', stack, conditionalState, negate, false)
  },

  OP_NOTIF(stack: StackType, conditionalState: Array<boolean>, negate: number) {
    return beginConditional('OP_NOTIF', stack, conditionalState, negate, true)
  },

  OP_ELSE(stack: StackType, conditionalState: Array<boolean>, negate: number) {
    if (!conditionalState) return null
    if (conditionalState?.length === 0) {
      return {
        value: null,
        error: 'OP_ELSE: Unbalanced conditional',
      }
    }
    // Flip the current state element
    conditionalState[conditionalState.length - 1] =
      !conditionalState[conditionalState.length - 1]
    // If the current state element is false we increment this.negate taking us
    // "further away" from executing code. If state is true we decrement,
    // bring us closer to this.negate === 0 when code gets executed.
    if (!conditionalState[conditionalState.length - 1]) {
      negate++
    } else {
      negate--
    }

    return {
      value: negate,
      error: null,
    }
  },

  OP_ENDIF(stack: StackType, conditionalState: Array<boolean>, negate: number) {
    if (!conditionalState) return null

    if (conditionalState.length === 0) {
      return {
        value: null,
        error: 'OP_ENDIF: Unbalanced conditional',
      }
    }

    // Close a branch by removing the current state element
    if (!conditionalState.pop()) {
      // If the state we just closed was not-executing
      // that means we are getting closer to executing again.
      negate--
    }
    return {
      value: negate,
      error: null,
    }
  },
  OP_SHA256: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_SHA256 requires 1 item on the stack',
      }
    }
    const a = stack?.pop()
    return {
      value: crypto
        .createHash('sha256')
        .update(a?.toString()?.toLowerCase() || '')
        .digest('hex')
        .toUpperCase(),
      error: null,
    }
  },
  OP_RIPEMD160: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_RIPEMD160 requires 1 item on the stack',
      }
    }
    const a = stack?.pop()
    return {
      value: crypto
        .createHash('rmd160')
        .update(a?.toString()?.toLowerCase() || '')
        .digest('hex')
        .toUpperCase(),
      error: null,
    }
  },
  OP_HASH160: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_HASH160 requires 1 item on the stack',
      }
    }
    const a = stack?.pop()
    return {
      value: crypto
        .createHash('rmd160')
        .update(
          crypto
            .createHash('sha256')
            .update(a?.toString()?.toLowerCase() || '')
            .digest('hex')
        )
        .digest('hex')
        .toUpperCase(),
      error: null,
    }
  },
  OP_HASH256: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_HASH256 requires 1 item on the stack',
      }
    }
    const a = stack?.pop()
    return {
      value: crypto
        .createHash('sha256')
        .update(
          crypto
            .createHash('sha256')
            .update(a?.toString()?.toLowerCase() || '')
            .digest('hex')
        )
        .digest('hex')
        .toUpperCase(),
      error: null,
    }
  },
  OP_CHECKSIG: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 2) {
      return {
        value: null,
        error: 'OP_CHECKSIG requires 2 items on the stack',
      }
    }
    const key = stack.pop()
    const sig = stack.pop()
    return {
      value: symbolicSigMatches('SIG', 'PUBKEY', sig, key),
      error: null,
    }
  },
  OP_CHECKSIGVERIFY: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_CHECKSIGVERIFY', stack, 2)
    if (missing) return missing
    const key = stack.pop()
    const sig = stack.pop()
    if (!symbolicSigMatches('SIG', 'PUBKEY', sig, key)) {
      return fail('OP_CHECKSIGVERIFY: signature verification failed')
    }
    return ok()
  },
  OP_CHECKSIGADD: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 3) {
      return {
        value: null,
        error: 'OP_CHECKSIGADD requires 3 items on the stack',
      }
    }

    const pubkey = stack.pop()
    const n = Number(stack.pop())
    const sig = stack.pop()

    if (!Number.isInteger(n)) {
      return {
        value: null,
        error: `OP_CHECKSIGADD: requires second value to be an integer`,
      }
    }

    if (n < -2147483648 || n > 2147483647) {
      return {
        value: null,
        error: `OP_CHECKSIGADD: counter n must be within 4 bytes, got: ${n}`,
      }
    }

    const key = getKey(pubkey)?.value?.toUpperCase()
    if (!key) {
      return {
        value: null,
        error: `OP_CHECKSIGADD: invalid public key: ${pubkey}`,
      }
    }

    if (!sig || sig === '' || sig === 0 || sig === '0') {
      return {
        value: n,
        error: null,
      }
    }

    const sigVal = getSig(sig)?.value?.toUpperCase()
    if (!sigVal) {
      return {
        value: null,
        error: `OP_CHECKSIGADD: invalid signature format: ${sig}`,
      }
    }

    if (key !== sigVal) {
      return {
        value: null,
        error: `OP_CHECKSIGADD: non-empty signature failed verification`,
      }
    }

    return {
      value: n + 1,
      error: null,
    }
  },
  OP_CHECKMULTISIG: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_CHECKMULTISIG requires at least 1 item on the stack',
      }
    }

    const maybeN = stack.pop() ?? ''
    const n = typeof maybeN === 'number' && maybeN
    if (!n) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG invalid n: ${maybeN}`,
      }
    }
    if (stack.length < n + 1) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG n=${n} not enough items on the stack`,
      }
    }

    const keys = []
    for (let i = 0; i < n; i++) {
      keys.unshift(stack.pop() as never)
    }

    const maybeM = stack.pop() ?? ''
    const m = typeof maybeM === 'number' && maybeM
    if (!m) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG invalid m: ${maybeM}`,
      }
    }
    if (stack?.length < m) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG m=${m} not enough items on the stack`,
      }
    }
    if (m < 0) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG invalid m: ${m} < 0`,
      }
    }
    if (m > n) {
      return {
        value: null,
        error: `OP_CHECKMULTISIG invalid m > n: ${m} > ${n}`,
      }
    }

    const sigs = []
    for (let i = 0; i < m; i++) {
      sigs.unshift(stack.pop() as never)
    }

    while (keys.length) {
      const key = keys.pop() || ''
      const sig = sigs[sigs.length - 1]
      if (
        getKey(key)?.value === getSig(sig)?.value &&
        getKey(key)?.value !== null
      ) {
        sigs.pop()
      }
      if (sigs.length === 0) {
        break
      }
    }

    if (stack.length < 1) {
      return {
        value: null,
        error:
          'OP_CHECKMULTISIG requires one additional unused item on the stack',
      }
    }
    stack.pop()
    return {
      value: sigs.length === 0,
      error: null,
    }
  },
  OP_EQUAL: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 2) {
      return {
        value: null,
        error: 'OP_EQUAL requires 2 items on the stack',
      }
    }
    const a = stack.pop()
    const b = stack.pop()

    return {
      value: a == b,
      error: null,
    }
  },
  OP_EQUALVERIFY: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 2) {
      return {
        value: null,
        error: 'OP_EQUALVERIFY requires two items on the stack',
      }
    }
    const a = stack.pop()
    const b = stack.pop()

    if (a != b) {
      return {
        value: null,
        error: 'OP_EQUALVERIFY: top two stack elements are not equal',
      }
    }

    return {
      value: null,
      error: null,
    }
  },
  OP_SIZE: (stack: StackType) => {
    if (!stack) return null
    if (stack[stack.length - 1] === undefined) {
      return {
        value: null,
        error: 'OP_SIZE requires at least one item on the stack',
      }
    }
    const lastStackItem = stack[stack?.length - 1]
    if (
      lastStackItem !== undefined &&
      typeof lastStackItem === 'string' &&
      isNaN(Number(lastStackItem))
    ) {
      return {
        value: lastStackItem?.toString()?.length / 2,
        error: null,
      }
    }
    if (stack[stack?.length - 1] === true) {
      return {
        value: 1,
        error: null,
      }
    } else if (!!stack[stack?.length - 1] === false) {
      return {
        value: 0,
        error: null,
      }
    }
    return {
      value: Math.ceil(
        Number(stack[stack?.length - 1])?.toString(16).length - 1
      ),
      error: null,
    }
  },
  OP_DUP: (stack: StackType) => {
    if (!stack) return null
    if (stack.length < 1) {
      return {
        value: null,
        error: 'OP_DUP requires at least one item on the stack',
      }
    }
    return {
      value: stack[stack?.length - 1],
      error: null,
    }
  },
  OP_DROP: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_DROP requires at least one item on the stack',
      }
    }
    stack?.pop()
  },
  OP_VERIFY: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 1) {
      return {
        value: null,
        error: 'OP_VERIFY requires at least one item on the stack',
      }
    }
    const a = stack?.pop()
    if (a != true) {
      return {
        value: null,
        error: 'OP_VERIFY: top stack element is not true',
      }
    }
  },
  OP_CHECKMULTISIGVERIFY: (stack: StackType) => {
    if (!stack) return null
    const result = opFunctions.OP_CHECKMULTISIG(stack) as OpResult
    if (result?.error) {
      return fail(
        result.error.replace('OP_CHECKMULTISIG', 'OP_CHECKMULTISIGVERIFY')
      )
    }
    if (!result?.value) {
      return fail('OP_CHECKMULTISIGVERIFY: signature verification failed')
    }
    return ok()
  },
  OP_SHA1: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_SHA1', stack, 1)
    if (missing) return missing
    const a = stack.pop()
    return ok(
      crypto
        .createHash('sha1')
        .update(a?.toString()?.toLowerCase() || '')
        .digest('hex')
        .toUpperCase()
    )
  },

  // Flow control
  OP_RETURN: (stack: StackType) => {
    if (!stack) return null
    return fail('OP_RETURN: script marked as unspendable')
  },

  // Stack manipulation. These rearrange the stack in place and push nothing
  // via the return value.
  OP_TOALTSTACK: (stack: StackType, altstack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_TOALTSTACK', stack, 1)
    if (missing) return missing
    altstack.push(stack.pop() as StackItem)
    return ok()
  },
  OP_FROMALTSTACK: (stack: StackType, altstack: StackType) => {
    if (!stack) return null
    if (altstack.length < 1) {
      return fail('OP_FROMALTSTACK requires 1 item on the alt stack')
    }
    stack.push(altstack.pop() as StackItem)
    return ok()
  },
  OP_IFDUP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_IFDUP', stack, 1)
    if (missing) return missing
    const top = stack[stack.length - 1]
    if (isTruthy(top)) stack.push(top)
    return ok()
  },
  OP_DEPTH: (stack: StackType) => {
    if (!stack) return null
    return ok(stack.length)
  },
  OP_NIP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_NIP', stack, 2)
    if (missing) return missing
    stack.splice(stack.length - 2, 1)
    return ok()
  },
  OP_OVER: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_OVER', stack, 2)
    if (missing) return missing
    stack.push(stack[stack.length - 2])
    return ok()
  },
  OP_PICK: (stack: StackType) => {
    if (!stack) return null
    const nums = popNums('OP_PICK', stack, 1)
    if (!Array.isArray(nums)) return nums
    const n = nums[0]
    if (n < 0 || n >= stack.length) {
      return fail(`OP_PICK: index ${n} out of range`)
    }
    stack.push(stack[stack.length - 1 - n])
    return ok()
  },
  OP_ROLL: (stack: StackType) => {
    if (!stack) return null
    const nums = popNums('OP_ROLL', stack, 1)
    if (!Array.isArray(nums)) return nums
    const n = nums[0]
    if (n < 0 || n >= stack.length) {
      return fail(`OP_ROLL: index ${n} out of range`)
    }
    const [item] = stack.splice(stack.length - 1 - n, 1)
    stack.push(item)
    return ok()
  },
  OP_ROT: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_ROT', stack, 3)
    if (missing) return missing
    const [item] = stack.splice(stack.length - 3, 1)
    stack.push(item)
    return ok()
  },
  OP_SWAP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_SWAP', stack, 2)
    if (missing) return missing
    const [item] = stack.splice(stack.length - 2, 1)
    stack.push(item)
    return ok()
  },
  OP_TUCK: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_TUCK', stack, 2)
    if (missing) return missing
    stack.splice(stack.length - 2, 0, stack[stack.length - 1])
    return ok()
  },
  OP_2DROP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_2DROP', stack, 2)
    if (missing) return missing
    stack.splice(stack.length - 2, 2)
    return ok()
  },
  OP_2DUP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_2DUP', stack, 2)
    if (missing) return missing
    stack.push(...stack.slice(-2))
    return ok()
  },
  OP_3DUP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_3DUP', stack, 3)
    if (missing) return missing
    stack.push(...stack.slice(-3))
    return ok()
  },
  OP_2OVER: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_2OVER', stack, 4)
    if (missing) return missing
    stack.push(...stack.slice(-4, -2))
    return ok()
  },
  OP_2ROT: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_2ROT', stack, 6)
    if (missing) return missing
    stack.push(...stack.splice(stack.length - 6, 2))
    return ok()
  },
  OP_2SWAP: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_2SWAP', stack, 4)
    if (missing) return missing
    stack.push(...stack.splice(stack.length - 4, 2))
    return ok()
  },

  // Numeric. Comparisons push 1/0 like Bitcoin's script numbers.
  OP_1ADD: unaryNumOp('OP_1ADD', (a) => a + 1),
  OP_1SUB: unaryNumOp('OP_1SUB', (a) => a - 1),
  OP_NEGATE: unaryNumOp('OP_NEGATE', (a) => -a),
  OP_ABS: unaryNumOp('OP_ABS', (a) => Math.abs(a)),
  OP_NOT: unaryNumOp('OP_NOT', (a) => (a === 0 ? 1 : 0)),
  OP_0NOTEQUAL: unaryNumOp('OP_0NOTEQUAL', (a) => (a !== 0 ? 1 : 0)),
  OP_SUB: binaryNumOp('OP_SUB', (a, b) => a - b),
  OP_BOOLAND: binaryNumOp('OP_BOOLAND', (a, b) => (a !== 0 && b !== 0 ? 1 : 0)),
  OP_BOOLOR: binaryNumOp('OP_BOOLOR', (a, b) => (a !== 0 || b !== 0 ? 1 : 0)),
  OP_NUMEQUAL: binaryNumOp('OP_NUMEQUAL', (a, b) => (a === b ? 1 : 0)),
  OP_NUMEQUALVERIFY: (stack: StackType) => {
    if (!stack) return null
    const nums = popNums('OP_NUMEQUALVERIFY', stack, 2)
    if (!Array.isArray(nums)) return nums
    if (nums[0] !== nums[1]) {
      return fail('OP_NUMEQUALVERIFY: top two numbers are not equal')
    }
    return ok()
  },
  OP_NUMNOTEQUAL: binaryNumOp('OP_NUMNOTEQUAL', (a, b) => (a !== b ? 1 : 0)),
  OP_LESSTHAN: binaryNumOp('OP_LESSTHAN', (a, b) => (a < b ? 1 : 0)),
  OP_GREATERTHAN: binaryNumOp('OP_GREATERTHAN', (a, b) => (a > b ? 1 : 0)),
  OP_LESSTHANOREQUAL: binaryNumOp('OP_LESSTHANOREQUAL', (a, b) =>
    a <= b ? 1 : 0
  ),
  OP_GREATERTHANOREQUAL: binaryNumOp('OP_GREATERTHANOREQUAL', (a, b) =>
    a >= b ? 1 : 0
  ),
  OP_MIN: binaryNumOp('OP_MIN', (a, b) => Math.min(a, b)),
  OP_MAX: binaryNumOp('OP_MAX', (a, b) => Math.max(a, b)),
  OP_WITHIN: (stack: StackType) => {
    if (!stack) return null
    // x min max -> 1 if min <= x < max
    const nums = popNums('OP_WITHIN', stack, 3)
    if (!Array.isArray(nums)) return nums
    const [x, min, max] = nums
    return ok(min <= x && x < max ? 1 : 0)
  },

  //Disbaled or experimental opcodes
  // Hashcover (experimental): SHRINCS hash-based signature check. The real
  // opcode format and semantics are TBD; this models it symbolically like
  // OP_CHECKSIG, with SHRINCS_SIG(x) valid for SHRINCS_PUBKEY(x).
  OP_CHECKSHRINCS: (stack: StackType) => {
    if (!stack) return null
    const missing = requireItems('OP_CHECKSHRINCS', stack, 2)
    if (missing) return missing
    const key = stack.pop()
    const sig = stack.pop()
    if (!getLabel('SHRINCS_PUBKEY', key)) {
      return fail(`OP_CHECKSHRINCS: invalid SHRINCS public key: ${key}`)
    }
    return ok(symbolicSigMatches('SHRINCS_SIG', 'SHRINCS_PUBKEY', sig, key))
  },
  OP_CAT: (stack: StackType) => {
    if (!stack) return null
    if (stack?.length < 2) {
      return {
        value: null,
        error: 'OP_CAT requires at least two items on the stack',
      }
    }
    const a = stack?.pop()!.toString()
    const b = stack?.pop()!.toString()
    return {
      value: b?.concat(a),
      error: null,
    }
  },
}

export const OpCodeTypes = {
  INITIAL_STACK: 'initial-stack',
  OP_TRUE: 'constant',
  OP_FALSE: 'constant',
  OP_0: 'constant',
  OP_1: 'constant',
  OP_1NEGATE: 'constant',
  OP_2: 'constant',
  OP_3: 'constant',
  OP_4: 'constant',
  OP_5: 'constant',
  OP_6: 'constant',
  OP_7: 'constant',
  OP_8: 'constant',
  OP_9: 'constant',
  OP_10: 'constant',
  OP_11: 'constant',
  OP_12: 'constant',
  OP_13: 'constant',
  OP_14: 'constant',
  OP_15: 'constant',
  OP_16: 'constant',

  OP_ADD: 'arithmetic',
  OP_SUB: 'arithmetic',
  OP_1ADD: 'arithmetic',
  OP_1SUB: 'arithmetic',
  OP_NEGATE: 'arithmetic',
  OP_ABS: 'arithmetic',
  OP_NOT: 'arithmetic',
  OP_0NOTEQUAL: 'arithmetic',
  OP_BOOLAND: 'arithmetic',
  OP_BOOLOR: 'arithmetic',
  OP_NUMEQUAL: 'arithmetic',
  OP_NUMEQUALVERIFY: 'arithmetic',
  OP_NUMNOTEQUAL: 'arithmetic',
  OP_LESSTHAN: 'arithmetic',
  OP_GREATERTHAN: 'arithmetic',
  OP_LESSTHANOREQUAL: 'arithmetic',
  OP_GREATERTHANOREQUAL: 'arithmetic',
  OP_MIN: 'arithmetic',
  OP_MAX: 'arithmetic',
  OP_WITHIN: 'arithmetic',

  OP_PUSH: 'data-push',

  OP_CHECKLOCKTIMEVERIFY: 'lock-time',
  OP_CHECKSEQUENCEVERIFY: 'lock-time',

  OP_IF: 'conditional',
  OP_NOTIF: 'conditional',
  OP_ELSE: 'conditional',
  OP_ENDIF: 'conditional',

  OP_SHA1: 'crypto',
  OP_SHA256: 'crypto',
  OP_RIPEMD160: 'crypto',
  OP_HASH160: 'crypto',
  OP_HASH256: 'crypto',
  OP_CHECKSIG: 'crypto',
  OP_CHECKSIGVERIFY: 'crypto',
  OP_CHECKSIGADD: 'crypto',
  OP_CHECKMULTISIG: 'crypto',
  OP_CHECKMULTISIGVERIFY: 'crypto',
  OP_CHECKSHRINCS: 'crypto',

  OP_EQUAL: 'bitwise',
  OP_EQUALVERIFY: 'bitwise',

  OP_SIZE: 'stack',
  OP_DUP: 'stack',
  OP_DROP: 'stack',
  OP_2DROP: 'stack',
  OP_2DUP: 'stack',
  OP_3DUP: 'stack',
  OP_2OVER: 'stack',
  OP_2ROT: 'stack',
  OP_2SWAP: 'stack',
  OP_IFDUP: 'stack',
  OP_DEPTH: 'stack',
  OP_NIP: 'stack',
  OP_OVER: 'stack',
  OP_PICK: 'stack',
  OP_ROLL: 'stack',
  OP_ROT: 'stack',
  OP_SWAP: 'stack',
  OP_TUCK: 'stack',
  OP_TOALTSTACK: 'stack',
  OP_FROMALTSTACK: 'stack',
  OP_VERIFY: 'stack',
  OP_NOP: 'stack',
  OP_RETURN: 'stack',
  OP_CAT: 'stack',
}

export const OpCodeHex = {
  INITIAL_STACK: 'initial-stack',
  OP_TRUE: '51',
  OP_FALSE: '00',
  OP_0: '00',
  OP_1: '51',
  OP_1NEGATE: '4f',
  OP_2: '52',
  OP_3: '53',
  OP_4: '54',
  OP_5: '55',
  OP_6: '56',
  OP_7: '57',
  OP_8: '58',
  OP_9: '59',
  OP_10: '5a',
  OP_11: '5b',
  OP_12: '5c',
  OP_13: '5d',
  OP_14: '5e',
  OP_15: '5f',
  OP_16: '60',

  OP_ADD: '93',

  // hex values from 0-75 are all just pushing that length of data to the stack
  OP_PUSH: 'data-push',
  OP_PUSHDATA1: '4c',
  OP_PUSHDATA2: '4d',
  OP_PUSHDATA4: '4e',

  OP_CHECKLOCKTIMEVERIFY: 'b1',
  OP_CHECKSEQUENCEVERIFY: 'b2',

  OP_IF: '63',
  OP_ELSE: '67',
  OP_ENDIF: '68',

  OP_RIPEMD160: 'a6',
  OP_SHA256: 'a8',
  OP_HASH160: 'a9',
  OP_HASH256: 'aa',
  OP_CHECKSIG: 'ac',
  OP_CHECKMULTISIG: 'ae',
  OP_CHECKSIGADD: 'ba',

  OP_EQUAL: '87',
  OP_EQUALVERIFY: '88',

  OP_SIZE: '82',
  OP_DUP: '76',
  OP_DROP: '75',
  OP_VERIFY: '69',
  OP_NOP: '61',

  OP_CAT: '7e',
  OP_NOTIF: '64',
  OP_RETURN: '6a',
  OP_TOALTSTACK: '6b',
  OP_FROMALTSTACK: '6c',
  OP_2DROP: '6d',
  OP_2DUP: '6e',
  OP_3DUP: '6f',
  OP_2OVER: '70',
  OP_2ROT: '71',
  OP_2SWAP: '72',
  OP_IFDUP: '73',
  OP_DEPTH: '74',
  OP_NIP: '77',
  OP_OVER: '78',
  OP_PICK: '79',
  OP_ROLL: '7a',
  OP_ROT: '7b',
  OP_SWAP: '7c',
  OP_TUCK: '7d',
  OP_1ADD: '8b',
  OP_1SUB: '8c',
  OP_NEGATE: '8f',
  OP_ABS: '90',
  OP_NOT: '91',
  OP_0NOTEQUAL: '92',
  OP_SUB: '94',
  OP_BOOLAND: '9a',
  OP_BOOLOR: '9b',
  OP_NUMEQUAL: '9c',
  OP_NUMEQUALVERIFY: '9d',
  OP_NUMNOTEQUAL: '9e',
  OP_LESSTHAN: '9f',
  OP_GREATERTHAN: 'a0',
  OP_LESSTHANOREQUAL: 'a1',
  OP_GREATERTHANOREQUAL: 'a2',
  OP_MIN: 'a3',
  OP_MAX: 'a4',
  OP_WITHIN: 'a5',
  OP_SHA1: 'a7',
  OP_CHECKSIGVERIFY: 'ad',
  OP_CHECKMULTISIGVERIFY: 'af',

  // Placeholder byte (an OP_SUCCESSx slot in tapscript); Hashcover has not
  // assigned an opcode yet
  OP_CHECKSHRINCS: 'bb',
}

const internalOpCodes = ['INITIAL_STACK']

const disabledOpCodes = EXPERIMENTAL_OPCODES

export const OpCodeArray = Object.keys(OpCodeTypes).filter(
  (key) => !internalOpCodes.includes(key) && !disabledOpCodes.includes(key)
)

export const OpCodeArrayEnabled = Object.keys(OpCodeTypes).filter(
  (key) => !internalOpCodes.includes(key)
)
