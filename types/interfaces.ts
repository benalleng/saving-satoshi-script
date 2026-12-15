import { Dispatch, SetStateAction } from 'react'
import { StackType, SuccessNumbers } from 'types'
import { TokenTypes, LessonDirection, LessonView } from './enums'

export interface OpRunnerTypes {
  success: boolean | SuccessNumbers
  setSuccess: Dispatch<SetStateAction<number | boolean>>
  answerScript?: string[]
  children?: React.ReactNode
  readOnly?: boolean
  prePopulate?: boolean
  advancedChallenge?: boolean
  initialHeight?: number
  initialStackSuccess?: string
  nextStepMessage?: string
}

export interface LessonContextType {
  direction: LessonDirection
  activeView: LessonView
  setActiveView: (view: LessonView) => void
}

export interface Token {
  type: TokenTypes
  resolves: string | number | boolean | null
  value: string
}

export interface Operation {
  tokenType?: TokenTypes | null
  resolves?: string | number | boolean | null
  value?: string | null
  type: string | null
}

export interface State {
  stack: StackType
  operation: Operation
  step: number
  negate: number
  height?: number | null
  nSequenceTime?: number | null
  error?: RunnerError
}

export interface RunnerError {
  type: string
  message: string | null
}
