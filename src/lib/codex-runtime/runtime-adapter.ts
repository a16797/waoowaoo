export type RuntimeJsonPrimitive = string | number | boolean | null

export type RuntimeJsonValue =
  | RuntimeJsonPrimitive
  | RuntimeJsonValue[]
  | { [key: string]: RuntimeJsonValue }

export type RuntimeJsonObject = { [key: string]: RuntimeJsonValue }

export type RuntimeRequestId = string | number

export type RuntimeClientInfo = {
  readonly name: string
  readonly title: string | null
  readonly version: string
}

export type RuntimeInitializeCapabilities = {
  readonly experimentalApi: boolean
  readonly requestAttestation: boolean
  readonly mcpServerOpenaiFormElicitation?: boolean
  readonly optOutNotificationMethods?: readonly string[] | null
}

export type RuntimeInitializeResult = {
  readonly userAgent: string
  readonly codexHome: string
  readonly platformFamily: string
  readonly platformOs: string
  readonly raw: RuntimeJsonObject
}

export type RuntimeImageDetail = 'auto' | 'low' | 'high' | 'original'

export type RuntimeUserInput =
  | {
      readonly type: 'text'
      readonly text: string
    }
  | {
      readonly type: 'image'
      readonly url: string
      readonly detail?: RuntimeImageDetail
    }
  | {
      readonly type: 'localImage'
      readonly path: string
      readonly detail?: RuntimeImageDetail
    }
  | {
      readonly type: 'skill'
      readonly name: string
      readonly path: string
    }
  | {
      readonly type: 'mention'
      readonly name: string
      readonly path: string
    }

export type RuntimeApprovalPolicy =
  | 'untrusted'
  | 'on-request'
  | 'never'
  | {
      readonly granular: {
        readonly sandbox_approval: boolean
        readonly rules: boolean
        readonly skill_approval: boolean
        readonly request_permissions: boolean
        readonly mcp_elicitations: boolean
      }
    }

export type RuntimeSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'

export type RuntimeSandboxPolicy =
  | {
      readonly type: 'dangerFullAccess'
    }
  | {
      readonly type: 'readOnly'
      readonly networkAccess: boolean
    }
  | {
      readonly type: 'externalSandbox'
      readonly networkAccess?: 'restricted' | 'enabled'
    }
  | {
      readonly type: 'workspaceWrite'
      readonly writableRoots: readonly string[]
      readonly networkAccess: boolean
      readonly excludeTmpdirEnvVar: boolean
      readonly excludeSlashTmp: boolean
    }

export type RuntimePersonality = 'none' | 'friendly' | 'pragmatic'
export type RuntimeReasoningSummary = 'auto' | 'concise' | 'detailed' | 'none'
export type RuntimeTurnStatus = 'completed' | 'interrupted' | 'failed' | 'inProgress'
export type RuntimeCollaborationMode = {
  readonly mode: 'default' | 'plan'
  readonly settings: {
    readonly model: string
    readonly reasoning_effort: string | null
    /** null selects Codex's built-in instructions for this native mode. */
    readonly developer_instructions: string | null
  }
}

export type RuntimeThread = {
  readonly id: string
  readonly raw: RuntimeJsonObject
}

export type RuntimeTurn = {
  readonly id: string
  readonly status: RuntimeTurnStatus
  readonly raw: RuntimeJsonObject
}

export type RuntimeThreadStartParams = {
  readonly model?: string
  readonly modelProvider?: string
  readonly serviceTier?: string | null
  readonly cwd?: string
  readonly approvalPolicy?: RuntimeApprovalPolicy
  readonly sandbox?: RuntimeSandboxMode
  readonly config?: RuntimeJsonObject
  readonly serviceName?: string
  readonly baseInstructions?: string
  readonly developerInstructions?: string
  readonly personality?: RuntimePersonality
  readonly ephemeral?: boolean
}

export type RuntimeThreadResumeParams = {
  readonly threadId: string
  readonly model?: string
  readonly modelProvider?: string
  readonly serviceTier?: string | null
  readonly cwd?: string
  readonly approvalPolicy?: RuntimeApprovalPolicy
  readonly sandbox?: RuntimeSandboxMode
  readonly config?: RuntimeJsonObject
  readonly baseInstructions?: string
  readonly developerInstructions?: string
  readonly personality?: RuntimePersonality
}

export type RuntimeThreadReadParams = {
  readonly threadId: string
  readonly includeTurns?: boolean
}

export type RuntimeSkillsListParams = {
  readonly cwds?: readonly string[]
  readonly forceReload?: boolean
}

export type RuntimeSkillMetadata = {
  readonly name: string
  readonly description: string
  readonly path: string
  readonly scope: 'user' | 'repo' | 'system' | 'admin'
  readonly enabled: boolean
}

export type RuntimeSkillError = {
  readonly path: string
  readonly message: string
}

export type RuntimeSkillsListEntry = {
  readonly cwd: string
  readonly skills: readonly RuntimeSkillMetadata[]
  readonly errors: readonly RuntimeSkillError[]
}

export type RuntimeSkillsListResponse = {
  readonly data: readonly RuntimeSkillsListEntry[]
}

/** The subscription/account kinds currently exposed by Codex app-server. */
export type RuntimeAccountPlanType =
  | 'free'
  | 'go'
  | 'plus'
  | 'pro'
  | 'prolite'
  | 'team'
  | 'self_serve_business_usage_based'
  | 'business'
  | 'ent26'
  | 'enterprise_cbp_usage_based'
  | 'enterprise'
  | 'edu'
  | 'unknown'

export type RuntimeAccount =
  | {
      readonly type: 'apiKey'
    }
  | {
      readonly type: 'chatgpt'
      readonly email: string | null
      readonly planType: RuntimeAccountPlanType
    }
  | {
      readonly type: 'amazonBedrock'
      readonly usesCodexManagedCredentials: boolean
    }

export type RuntimeAccountReadParams = {
  /** Request a proactive refresh before reading the managed account. */
  readonly refreshToken?: boolean
}

export type RuntimeAccountReadResponse = {
  readonly account: RuntimeAccount | null
  readonly requiresOpenAiAuth: boolean
}

export type RuntimeAccountLoginStartParams = {
  readonly type: 'chatgptDeviceCode'
}

export type RuntimeAccountLoginStartResponse = {
  readonly type: 'chatgptDeviceCode'
  readonly loginId: string
  readonly verificationUrl: string
  readonly userCode: string
}

export type RuntimeAccountLoginCancelParams = {
  readonly loginId: string
}

export type RuntimeAccountLoginCancelResponse = {
  readonly status: 'canceled' | 'notFound'
}

export type RuntimeModelReasoningEffortOption = {
  readonly reasoningEffort: string
  readonly description: string
}

export type RuntimeModelAvailabilityNux = {
  readonly message: string
}

export type RuntimeModelUpgradeInfo = {
  readonly model: string
  readonly upgradeCopy: string | null
  readonly modelLink: string | null
  readonly migrationMarkdown: string | null
}

export type RuntimeModelServiceTier = {
  readonly id: string
  readonly name: string
  readonly description: string
}

export type RuntimeModel = {
  readonly id: string
  readonly model: string
  readonly upgrade: string | null
  readonly upgradeInfo: RuntimeModelUpgradeInfo | null
  readonly availabilityNux: RuntimeModelAvailabilityNux | null
  readonly displayName: string
  readonly description: string
  readonly hidden: boolean
  readonly supportedReasoningEfforts: readonly RuntimeModelReasoningEffortOption[]
  readonly defaultReasoningEffort: string
  readonly inputModalities: readonly ('text' | 'image' | 'audio')[]
  readonly supportsPersonality: boolean
  readonly additionalSpeedTiers: readonly string[]
  readonly serviceTiers: readonly RuntimeModelServiceTier[]
  readonly defaultServiceTier: string | null
  readonly isDefault: boolean
}

export type RuntimeModelListParams = {
  readonly cursor?: string | null
  readonly limit?: number | null
  readonly includeHidden?: boolean | null
}

export type RuntimeModelListResponse = {
  readonly data: readonly RuntimeModel[]
  readonly nextCursor: string | null
}

export type RuntimeTurnStartParams = {
  readonly threadId: string
  readonly clientUserMessageId?: string
  readonly input: readonly RuntimeUserInput[]
  readonly cwd?: string
  readonly approvalPolicy?: RuntimeApprovalPolicy
  readonly sandboxPolicy?: RuntimeSandboxPolicy
  readonly model?: string
  readonly serviceTier?: string | null
  readonly effort?: string
  readonly summary?: RuntimeReasoningSummary
  readonly personality?: RuntimePersonality
  readonly outputSchema?: RuntimeJsonValue
  readonly collaborationMode?: RuntimeCollaborationMode
}

export type RuntimeTurnSteerParams = {
  readonly threadId: string
  readonly clientUserMessageId?: string
  readonly input: readonly RuntimeUserInput[]
  readonly expectedTurnId: string
}

export type RuntimeTurnInterruptParams = {
  readonly threadId: string
  readonly turnId: string
}

export type RuntimeServerRequest = {
  readonly id: RuntimeRequestId
  readonly method: string
  readonly params: RuntimeJsonObject
}

export type RuntimeServerRequestResponse =
  | {
      readonly id: RuntimeRequestId
      readonly result: RuntimeJsonValue
    }
  | {
      readonly id: RuntimeRequestId
      readonly error: {
        readonly code: number
        readonly message: string
        readonly data?: RuntimeJsonValue
      }
    }

export type RuntimeEvent =
  | {
      readonly type: 'notification'
      readonly method: string
      readonly params: RuntimeJsonObject
    }
  | {
      readonly type: 'serverRequest'
      readonly request: RuntimeServerRequest
    }
  | {
      readonly type: 'processExited'
      readonly code: number | null
      readonly signal: NodeJS.Signals | null
      readonly expected: boolean
    }
  | {
      readonly type: 'protocolError'
      readonly error: Error
    }

export type RuntimeEventListener = (event: RuntimeEvent) => void

export interface RuntimeAdapter {
  readonly closed: boolean

  initialize(): Promise<RuntimeInitializeResult>
  readAccount(params?: RuntimeAccountReadParams): Promise<RuntimeAccountReadResponse>
  startAccountLogin(params?: RuntimeAccountLoginStartParams): Promise<RuntimeAccountLoginStartResponse>
  cancelAccountLogin(params: RuntimeAccountLoginCancelParams): Promise<RuntimeAccountLoginCancelResponse>
  logoutAccount(): Promise<void>
  listModels(params?: RuntimeModelListParams): Promise<RuntimeModelListResponse>
  startThread(params: RuntimeThreadStartParams): Promise<RuntimeThread>
  resumeThread(params: RuntimeThreadResumeParams): Promise<RuntimeThread>
  readThread(params: RuntimeThreadReadParams): Promise<RuntimeThread>
  listSkills(params: RuntimeSkillsListParams): Promise<RuntimeSkillsListResponse>
  startTurn(params: RuntimeTurnStartParams): Promise<RuntimeTurn>
  steerTurn(params: RuntimeTurnSteerParams): Promise<string>
  interruptTurn(params: RuntimeTurnInterruptParams): Promise<void>
  hasPendingServerRequest(requestId: RuntimeRequestId): boolean
  respondToServerRequest(response: RuntimeServerRequestResponse): Promise<void>
  subscribe(listener: RuntimeEventListener): () => void
  shutdown(): Promise<void>
}
