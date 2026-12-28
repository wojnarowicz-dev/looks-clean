// looks-clean — shared JSDoc contracts for checkJs. Runtime exports nothing.

/**
 * @typedef {import('web-tree-sitter').Node} TsNode
 * @typedef {import('web-tree-sitter').Tree} TsTree
 * @typedef {import('web-tree-sitter').Parser} TsParser
 */

/**
 * @typedef {'file' | 'dir' | 'root'} LayerMode
 * @typedef {'js' | 'java' | 'dart'} LangName
 * @typedef {'swallowed' | 'default-on-error' | 'no-timeout' | 'same-answer'} RuleId
 * @typedef {'text' | 'json' | 'sarif' | 'github'} OutputFormat
 * @typedef {'ambiguous' | 'tagged' | 'other'} AnswerKind
 * @typedef {'catch' | 'promise-catch' | 'error-branch'} HandlerKind
 * @typedef {'failure' | 'normal'} ReturnPath
 * @typedef {'too-few-peers' | 'no-convention' | 'not-minority'} SkipCause
 */

/**
 * @typedef {object} ClassifyResult
 * @property {AnswerKind} kind
 * @property {string | null} value
 */

/**
 * @typedef {object} CatchSite
 * @property {TsNode | null} body
 * @property {TsNode | null} param
 * @property {number} guardedFrom
 * @property {number} guardedTo
 * @property {TsNode | null} [opNode]
 */

/**
 * @typedef {object} Syntax
 * @property {string} name
 * @property {Set<string>} FUNCTION_TYPES
 * @property {Set<string>} STATEMENT_TYPES
 * @property {Set<string>} IDENT_TYPES
 * @property {Set<string>} BINDING_REF_TYPES
 * @property {Set<string>} TRACE_NAMES
 * @property {string} EXPRESSION_STATEMENT_TYPE
 * @property {Set<string>} STATEMENT_WRAPPER_TYPES
 * @property {Set<string>} LITERAL_TYPES
 * @property {Set<string>} RETHROW_TYPES
 * @property {string} BLOCK_TYPE
 * @property {Map<string, string>} AMBIGUOUS_LITERALS
 * @property {Set<string>} UNWRAP_TYPES
 * @property {string | null} OBJECT_LITERAL_TYPE
 * @property {Set<string>} CONSTRUCTION_TYPES
 * @property {boolean} OUTCOME_TAIL
 * @property {Set<string>} PRECONDITION_NAMES
 * @property {Array<[string, RegExp]>} ABSENCE_TESTS
 * @property {(node: TsNode) => boolean} isHandlerBody
 * @property {(node: TsNode) => TsNode | null} conditionOf
 * @property {(node: TsNode | null | undefined) => boolean} isBlock
 * @property {(node: TsNode) => boolean} isCall
 * @property {(node: TsNode) => boolean} [isTypeOnlyCall]
 * @property {(node: TsNode) => string} valueKey
 * @property {(node: TsNode) => TsNode | null} unwrapChild
 * @property {(fnNode: TsNode) => Set<string>} parameterNames
 * @property {(callNode: TsNode) => string} calleeText
 * @property {(callNode: TsNode) => string} chainHead
 * @property {(fnNode: TsNode) => TsNode | null} bodyOf
 * @property {(fnNode: TsNode) => TsNode | null} firstParam
 * @property {(param: TsNode) => string} bindingText
 * @property {(fnNode: TsNode) => TsNode | null} expressionBody
 * @property {(node: TsNode) => string} functionNameOf
 * @property {(node: TsNode) => CatchSite | null} catchSiteOf
 * @property {(node: TsNode) => CatchSite | null} promiseCatchOf
 * @property {(fnNode: TsNode) => boolean} isFailureOnlyCallback
 */

/**
 * @typedef {object} CliOptions
 * @property {string | undefined} root
 * @property {string | number | true} top
 * @property {string | number | true} minpop
 * @property {boolean} verbose
 * @property {boolean} quiet
 * @property {boolean} failOnState
 * @property {string} format
 * @property {string | null} sarif
 * @property {string} layer
 * @property {string | null} rule
 * @property {string | null} json
 * @property {boolean} all
 * @property {boolean} includeGenerated
 */

/**
 * @typedef {object} FindingMeta
 * @property {string} [unit]
 * @property {number} [peers]
 * @property {number} [safe]
 * @property {number} [odd]
 * @property {number} [conf]
 * @property {string | null} [layer]
 * @property {string | null} [layerKind]
 * @property {string | null} [family]
 * @property {string} [handler]
 * @property {string | null} [value]
 * @property {string} [guard]
 * @property {number} [emptyLine]
 * @property {string} [kind]
 * @property {number} [guarded]
 */

/**
 * @typedef {object} NeighbourNote
 * @property {string} file
 * @property {number} line
 * @property {string} note
 */

/**
 * @typedef {object} FindingDetail
 * @property {string} [snippet]
 * @property {boolean} [alone]
 * @property {string | null} [layerText]
 * @property {NeighbourNote[]} [neighbours]
 * @property {string | null} [value]
 * @property {string} [callee]
 * @property {string} [guard]
 * @property {number} [failureLine]
 * @property {number} [emptyLine]
 * @property {string} [emptyText]
 */

/**
 * @typedef {object} Finding
 * @property {string} rule
 * @property {string} file
 * @property {number} line
 * @property {string} anchor
 * @property {string} label
 * @property {FindingMeta} [meta]
 * @property {FindingDetail} [detail]
 * @property {string} [id]
 * @property {string} [detector]
 * @property {string} [unitId]
 * @property {string[]} [alsoBreaks]
 * @property {string[]} [changes]
 * @property {number} [wasLine]
 * @property {string} [reason]
 */

/**
 * @typedef {object} SkippedSite
 * @property {string} rule
 * @property {string} file
 * @property {number} line
 * @property {string} label
 * @property {SkipCause} cause
 * @property {string} reason
 */

/**
 * @typedef {object} RuleResult
 * @property {Finding[]} findings
 * @property {SkippedSite[]} skipped
 */

/**
 * @typedef {object} RuleContext
 * @property {number} minpop
 * @property {string} layerMode
 * @property {string | undefined} root
 */

/**
 * @typedef {object} FunctionSite
 * @property {string} id
 * @property {string} file
 * @property {string} name
 * @property {string} type
 * @property {number} line
 * @property {number} endLine
 * @property {number} startIndex
 * @property {number} endIndex
 * @property {string | null} parent
 * @property {string} lang
 * @property {TsNode} node
 * @property {ReturnSite[]} returns
 * @property {Set<string>} [params]
 * @property {boolean} [answerless]
 * @property {boolean} [constantAnswers]
 * @property {Collision | null} [_collision]
 * @property {string} [_disc]
 */

/**
 * @typedef {object} ReturnSite
 * @property {number} line
 * @property {ReturnPath} path
 * @property {boolean} guard
 * @property {AnswerKind} kind
 * @property {string | null} value
 * @property {string | null} potential
 * @property {boolean} literal
 * @property {string} text
 */

/**
 * @typedef {object} Collision
 * @property {string | null} value
 * @property {number} failureLine
 * @property {number} emptyLine
 * @property {string} emptyText
 */

/**
 * @typedef {object} HandlerEffects
 * @property {boolean} usesBinding
 * @property {boolean} logs
 * @property {boolean} rethrows
 * @property {boolean} assignsErrorTarget
 * @property {boolean} handlesFailure
 * @property {number} statements
 * @property {boolean} empty
 * @property {boolean} [explicitFallback]
 * @property {boolean} [cleanup]
 */

/**
 * @typedef {object} HandlerAnswer
 * @property {AnswerKind} kind
 * @property {string | null} value
 * @property {number} line
 * @property {string} text
 * @property {boolean} [assigned]
 */

/**
 * @typedef {object} HandlerSite
 * @property {string} file
 * @property {string} lang
 * @property {HandlerKind} kind
 * @property {number} line
 * @property {number} bodyLine
 * @property {string | null} fn
 * @property {string} fnName
 * @property {string | null} binding
 * @property {string[]} errorNames
 * @property {HandlerEffects} effects
 * @property {HandlerAnswer | null} answer
 * @property {number} startIndex
 * @property {number} endIndex
 * @property {number | null} guardedFrom
 * @property {number | null} guardedTo
 * @property {string | null} opText
 * @property {string} snippet
 * @property {string | null} family
 * @property {string | null} opLabel
 * @property {boolean} opDiscarded
 * @property {string} [_disc]
 */

/**
 * @typedef {object} ReadSite
 * @property {string} file
 * @property {string} lang
 * @property {number} line
 * @property {string} callee
 * @property {string} family
 * @property {string | null} fn
 * @property {string} fnName
 * @property {string | null} guard
 * @property {number} startIndex
 * @property {number} endIndex
 * @property {number} stmtStart
 * @property {number} stmtEnd
 * @property {boolean} discarded
 * @property {string} [_disc]
 */

/**
 * @typedef {object} AnalyseResult
 * @property {string} file
 * @property {FunctionSite[]} functions
 * @property {HandlerSite[]} handlers
 * @property {ReadSite[]} reads
 * @property {boolean} hasParseError
 */

/**
 * @typedef {object} IrProject
 * @property {FunctionSite[]} functions
 * @property {HandlerSite[]} handlers
 * @property {ReadSite[]} reads
 * @property {number} filesRead
 * @property {number} htmlBlocks
 * @property {string[]} parseErrors
 * @property {Array<{ file: string, why: string }>} generated
 * @property {(f: string) => string} rel
 */

/**
 * @typedef {object} FileBuckets
 * @property {string[]} script
 * @property {string[]} html
 * @property {Array<{ dir: string, pattern: string, files: number, capped: boolean }>} excludedDirs
 * @property {number} excludedFiles
 * @property {Array<{ dir: string, code: string }>} unreadableDirs
 */

/**
 * @typedef {object} LoadedConfig
 * @property {string | null} file
 * @property {string[]} exclude
 * @property {Map<string, string>} mute
 * @property {(p: string) => boolean} isExcluded
 * @property {(p: string) => string | null} excludedBy
 * @property {(id: string | undefined) => boolean} isMuted
 * @property {(absFile: string | null, line: number) => string | null} mutedByComment
 * @property {(id: string) => string} muteReason
 * @property {() => string} describe
 */

/**
 * @typedef {object} ScanCounts
 * @property {number} [files]
 * @property {number} [htmlBlocks]
 * @property {number} [functions]
 * @property {number} [handlers]
 * @property {number} [reads]
 * @property {number} [findings]
 * @property {number} [passedOver]
 * @property {number} [noConvention]
 * @property {number} [parseErrors]
 * @property {number} [generated]
 * @property {number} [unreadable]
 * @property {number} [notReadBehindExclusions]
 * @property {number} [mutedCount]
 */

/**
 * @typedef {object} ScanSummary
 * @property {number} actionable
 * @property {number} explained
 * @property {number} notApplicable
 * @property {number} unreachable
 */

/**
 * @typedef {object} ScanResult
 * @property {number} mutedCount
 * @property {number} mutedByCommentCount
 * @property {ScanSummary | null} summary
 * @property {number} version
 * @property {string} tool
 * @property {string} detector
 * @property {string | undefined} root
 * @property {string[]} args
 * @property {string} createdAt
 * @property {ScanCounts} counts
 * @property {Finding[]} findings
 */

/**
 * @typedef {object} SnapshotDiff
 * @property {Finding[]} added
 * @property {Finding[]} gone
 * @property {Finding[]} changed
 * @property {Finding[]} unchanged
 */

/**
 * @typedef {object} PreparedRun
 * @property {ScanResult} snap
 * @property {Finding[]} toShow
 * @property {SnapshotDiff | null} diff
 * @property {Finding[]} mutedByCommentList
 * @property {string | null} file
 * @property {boolean} showAll
 * @property {number} newCount
 */

/**
 * @typedef {object} GithubFinding
 * @property {string} [rule]
 * @property {string} [ruleId]
 * @property {string} [file]
 * @property {number} [line]
 * @property {string} [level]
 * @property {string} [message]
 */

/**
 * @typedef {object} SarifLocation
 * @property {{ uri?: string }} [artifactLocation]
 * @property {{ startLine?: number }} [region]
 */

/**
 * @typedef {object} SarifResult
 * @property {string} [ruleId]
 * @property {string} [level]
 * @property {{ text?: string }} [message]
 * @property {Array<{ physicalLocation?: SarifLocation }>} [locations]
 */

/**
 * @typedef {object} SarifInvocation
 * @property {boolean} [executionSuccessful]
 * @property {number} [exitCode]
 * @property {Array<{ message?: { text?: string } }>} [toolExecutionNotifications]
 */

/**
 * @typedef {object} SarifRun
 * @property {SarifResult[]} [results]
 * @property {SarifInvocation[]} [invocations]
 */

/**
 * @typedef {object} SarifDocument
 * @property {SarifRun[]} [runs]
 */

/**
 * @typedef {object} SarifBuildOptions
 * @property {string} [version]
 * @property {string} [root]
 * @property {string} [baseDir]
 * @property {boolean} [executionSuccessful]
 * @property {number} [exitCode]
 * @property {string} [notification]
 */

/**
 * @typedef {object} SarifRule
 * @property {string} id
 * @property {string} name
 * @property {string} level
 * @property {string} short
 * @property {string} full
 * @property {string} helpUri
 * @property {{ text: string, markdown: string }} help
 * @property {{ 'security-severity': string, tags: string[], precision: string }} properties
 */

/**
 * @typedef {object} JsonRpcMessage
 * @property {string} [jsonrpc]
 * @property {unknown} [id]
 * @property {string} [method]
 * @property {unknown} [params]
 */

/**
 * @typedef {object} PeerGroup
 * @property {unknown[]} members
 * @property {string} kind
 * @property {string} name
 * @property {string} disc
 * @property {boolean} tooFew
 * @property {boolean} noConvention
 */
