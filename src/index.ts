// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Curated public API of @mochi/web; `pnpm exec knip` from the workspace root
// measures what the app frontends import. It reports around thirty entries here
// as unused - shell helpers and structural type exports are exported
// regardless, and components this library only uses internally are not
// re-exported.

// UI Components
export * from './components/ui/alert-dialog'
export * from './components/ui/alert'
export * from './components/ui/attachment'
export * from './components/ui/badge'
export * from './components/ui/breadcrumb'
export * from './components/ui/button'
export * from './components/ui/bubble'
export * from './components/ui/card'
export * from './components/ui/copy-button'
export * from './components/ui/data-chip'
export * from './components/ui/editable-field-row'
export * from './components/ui/secret-field'
export * from './components/ui/checkbox'
export * from './components/ui/collapsible'
export * from './components/ui/combobox'
export * from './components/ui/command'
export * from './components/ui/create-entity-dialog'
export * from './components/ui/dialog'
export * from './components/ui/drawer'
export * from './components/ui/dropdown-menu'
export * from './components/ui/empty-state'
export * from './components/ui/form'
export * from './components/ui/image-lightbox'
export * from './components/ui/input'
export * from './components/ui/input-otp'
export * from './components/ui/label'
export * from './components/ui/popover'
export * from './components/ui/radio-group'
export * from './components/ui/filter-chips'
export * from './components/ui/responsive-dialog'
export * from './components/ui/scroll-area'
export * from './components/ui/select'
export * from './components/ui/sort-direction-button'
export * from './components/ui/sort-selector'
export * from './components/ui/separator'
export * from './components/ui/sheet'
export * from './components/ui/side-panel'
export * from './components/ui/sidebar'
export * from './components/ui/skeleton'
export * from './components/ui/card-skeleton'
export * from './components/ui/list-skeleton'
export * from './components/ui/detail-skeleton'
export * from './components/ui/loading-content'
export * from './components/ui/sonner'
export * from './components/ui/status-pill'
export * from './components/ui/slider'
export * from './components/ui/switch'
export * from './components/ui/table'
export * from './components/ui/tabs'
export * from './components/ui/textarea'
export * from './components/ui/tooltip'
export * from './components/ui/upload-progress'
export * from './components/ui/progress'

// Layout Components
export * from './components/layout/main'
export * from './components/layout/header'
export * from './components/layout/top-bar'
// NotificationList's props are Notification[], so the type has to leave the
// barrel with it - apps/menu imports both.
export {
  NotificationList,
  type Notification,
} from './components/layout/notification-menu'
export {
  notificationsAfter,
  applyNotificationsFrame,
  type NotificationFrame,
} from './lib/notification-frames'
export * from './components/layout/authenticated-layout'
export * from './components/layout/page-header'
export * from './components/layout/page-utility-bar'
export * from './components/layout/sticky-bar'
export * from './components/layout/game-header-stats'
export * from './components/layout/game-layout'
export * from './components/layout/game-route-layout'

// Entity object model Components - shared by the crm and projects apps
export * from './components/entity/entity-board-card'
export * from './components/entity/entity-field-editor'
export * from './components/entity/add-field-dialog'
export * from './components/entity/entity-board-column'
export * from './components/entity/entity-board-container'
export * from './components/entity/entity-field-dialog'
export * from './components/entity/entity-view-sheet'
export * from './components/entity/entity-object-detail-panel'
export * from './components/entity/entity-option-dialog'
export * from './components/entity/entity-tree-view'
export * from './components/entity/entity-design-preview'
export * from './components/entity/entity-activity-list'
export * from './components/entity/entity-object-links'
export * from './components/entity/entity-object-attachments'
export * from './components/entity/entity-view-options-bar'
export * from './components/entity/entity-comment-attachments'
export * from './components/entity/entity-comment-thread'
export * from './components/entity/entity-comment-list'
export * from './components/entity/entity-create-object-dialog'
export * from './components/entity/entity-duplicate-dialog'
export * from './components/entity/entity-objects-page'
export * from './components/entity/entity-queries'
export * from './components/entity/entity-settings-page'
export * from './components/entity/entity-design-layout'
export * from './components/entity/entity-design-page'
export * from './components/entity/entity-find-page'
export * from './components/entity/entity-load-error'
export * from './lib/composer-files'
export * from './lib/entity-access'
export * from './lib/create-entity-list-store'
export * from './lib/entity-sort'
export * from './lib/game-route'
export * from './lib/game-stats'
export * from './lib/game-clock'
export * from './lib/route-params'
export * from './lib/route-prefetch'
export * from './lib/lazy-part'
export * from './lib/part-failure'
export * from './lib/request-path'
export * from './lib/entity-endpoints'
export * from './lib/entity-api'
export * from './lib/entity-title'
export * from './components/entity/keyboard-shortcuts-help'

// Game Components - shared by the chess, go and words apps.
// The draw offer banner is chess and go only; words has no draw.
export * from './components/game/game-chat-input'
export * from './components/game/game-chat-message-list'
export * from './components/game/game-chat-panel'
export * from './components/game/game-chat-panels'
export * from './components/game/game-end-dialogs'
export * from './components/game/game-placeholder-page'
export * from './components/game/game-board-area'
export * from './components/game/game-board-frame'
export * from './components/game/game-move-list'
export * from './components/game/game-status-panel'
export * from './components/game/game-player-bar'
export * from './components/game/game-replay-controls'
export * from './components/game/game-stats-page'
export * from './components/game/game-draw-offer-banner'
export * from './components/game/game-empty-state'
export * from './components/game/game-new-game-dialog'
export * from './components/layout/back-button'
export * from './components/layout/section'

// Calendar Components - the grids, the mini month and their pure layout.
export * from './components/calendar/layout'
export * from './components/calendar/types'
export * from './components/calendar/colour-checkbox'
export * from './components/calendar/event-dot'
export * from './components/calendar/event-title'
export * from './components/calendar/status'
export * from './components/calendar/tooltip'
export * from './components/calendar/time-grid'
export * from './components/calendar/month-grid'
export * from './components/calendar/mini-month'
export * from './components/calendar/date-header'
export * from './components/ui/date-picker'
export * from './components/ui/time-picker'
export type {
  SidebarData,
  NavItem,
  NavCollapsible,
  NavSubItem,
  NavLink,
  NavAction,
  NavMenuItem,
} from './components/layout/types'

// Data Table Components

// Location Components
export * from './components/map-view'
export * from './components/place-picker'
export * from './components/travelling-picker'

// Shared Components
export * from './components/activity-timeline'
export * from './components/ai-prompts-editor'
export * from './components/banner-section'
export * from './components/audit-timeline'
export * from './components/options-menu'
export * from './components/attachment-gallery'
export * from './components/diff-viewer'
export * from './components/attachment-image'
export * from './components/tree-row'
export * from './components/tree-table-header'
export * from './components/list-section-header'
export * from './components/timezone-select'
export * from './lib/preference-utils'
export * from './lib/markdown-url'
export * from './components/load-more-trigger'
export * from './components/new-items-action'
export * from './components/network-setup'
export * from './components/share-menu'
export * from './components/confirm-dialog'
export * from './components/publish-choice'
export * from './components/attachment-composer'
export * from './components/comment-composer'
export * from './components/faceless-avatar'
export * from './components/entity-avatar'
export * from './components/member-list'
export * from './components/entity-banner'
export * from './components/entity-onboarding-empty-state'
export * from './components/list-card'
export * from './components/navigation-progress'
export * from './components/notification-category-button'
export * from './components/notification-source-icon'
export * from './components/notification-title'
export * from './components/responsive-confirm-dialog'
export * from './components/search-input'
export * from './components/server-documents-footer'
export * from './components/restore-banner'
export * from './components/step-up-dialog'
export * from './components/person-picker'
export * from './components/post-title-bar'
export * from './components/search-entity-page'
export * from './components/inline-entity-search'
export * from './components/quote-card'
export * from './components/recommended-entities'
export * from './components/sign-out-dialog'
export * from './components/colour-picker'
export * from './components/language-picker'
export * from './components/comment-tree-layout'
export * from './components/comment-thread-context'
export * from './components/comment-share-button'
export * from './components/mention-textarea'
export * from './components/header-search'
export * from './components/icon-button'
export * from './components/post-tags'
export * from './components/action-pill'
export * from './components/view-tabs'
export * from './components/lazy-boundary'
export { FirstLoad } from './components/first-load'

// Context Providers
export * from './context/theme-provider'
export * from './context/locale-provider'
export * from './context/i18n-provider'

// Entity object model - shared by the crm and projects apps
export * from './context/entity-sidebar-context'

// Game session - shared by the chess, go and words apps
export * from './context/game-sidebar-context'
export * from './context/game-websocket-context'
export * from './context/game-websocket-provider'
export * from './hooks/use-game-websocket'
export * from './hooks/use-game-replay'
export * from './hooks/use-load-all-pages'
export * from './hooks/use-now'
export * from './hooks/create-game-hooks'
export {
  createLastGameStorage,
  type LastGameStorage,
} from './hooks/use-last-game-storage'
export {
  createLastEntityStorage,
  type LastEntityStorage,
} from './hooks/use-last-entity-storage'
export * from './lib/create-saved-store'

// Stores
export * from './stores/auth-store'
export * from './stores/page-title-store'

// Hooks
export {
  useQueryWithError,
  useInfiniteQueryWithError,
} from './hooks/use-query-with-error'
export { default as useDialogState } from './hooks/use-dialog-state'
export * from './hooks/use-screen-size'
export * from './hooks/use-notification-category-picker'
export * from './hooks/use-push'
export * from './hooks/use-page-title'
export * from './hooks/use-page-visible'
export * from './hooks/use-resync-on-open'
export * from './lib/composing'
export * from './hooks/useAuth'
export * from './hooks/use-logout'
export * from './hooks/use-verify-session'
export * from './hooks/use-shell-overlay'
export * from './hooks/use-shell-immersive'
export * from './hooks/use-leave-guard'
export * from './hooks/use-video-thumbnail'
export * from './hooks/use-place-search'
export * from './hooks/use-lightbox-hash'
export * from './hooks/use-attachment-error'
export * from './hooks/use-resend'
export * from './hooks/use-image-object-urls'
export * from './hooks/use-accounts'
export * from './hooks/use-debounce'
export * from './hooks/use-keyboard-shortcuts'
export * from './hooks/use-entity-websocket'
export * from './hooks/use-entity-invalidation-websocket'
export {
  entityWebsocketManager,
  type EntityWebsocketEvent,
  type EntityWebsocketListener,
  type EntityWebsocketOptions,
} from './lib/entity-websocket-manager'
export { websocketProtocols } from './lib/websocket-token'
export * from './hooks/use-pending-items'
export * from './hooks/use-poll'
export * from './hooks/use-merge-on-scroll-top'
export * from './hooks/use-list-auto-animate'
export * from './hooks/use-progressive'
export { shellGet, type ShellReply } from './lib/shell-fetch'
export * from './hooks/use-drag-reorder'
export * from './hooks/use-persisted-reorder'
export * from './hooks/use-format'
export * from './hooks/use-field-type-labels'
export * from './hooks/use-upload-progress'
export * from './hooks/use-load-more'
export * from './hooks/use-game-chat-messages'
export * from './hooks/use-accent'
export * from './components/ui/load-more'
// Lib utilities
export * from './lib/create-app-client'
export {
  HttpError,
  isHttpError,
  type HttpErrorCode,
  type HttpHeaders,
  type HttpParams,
  type HttpRequestConfig,
  type HttpResponse,
  type HttpResponseType,
  type MochiRequestOptions,
  type TransferProgress,
  STALL,
  Unanswered,
} from './lib/http'
export {
  createHttpClient,
  type HttpClient,
  type HttpMethodConfig,
} from './lib/http-client'
export * from './lib/saved-api'
export * from './lib/api-client'
export {
  getAppPath,
  getRouterBasepath,
  getAppBasepath,
  createAppHistory,
  getApiBasepath,
  isDomainEntityRouting,
  getDomainEntity,
  getEntityFingerprint,
  normalizeEntityUrl,
  absoluteRouteUrl,
} from './lib/app-path'
export {
  isInShell,
  initShellBridge,
  shellNavigateBack,
  shellNavigateExternal,
  shellOpenExternal,
  shellNavigateTop,
  shellDownload,
  shellSaveBlob,
  shellSetTitle,
  shellSetSidebarState,
  shellSetSidebarPresent,
  shellSetImmersive,
  shellSetUnsaved,
  shellAnswerLeave,
  shellSetLocale,
  shellSetLanguage,
  shellSetAvatar,
  onShellMessage,
  getShellInitData,
  shellIdentity,
  isOwnResource,
  safeCookieSet,
  installShellLinkInterceptor,
  installShellNavigationSync,
  installShellClipboardProxy,
  authenticatedUrl,
  shellClipboardWrite,
  shellRequestPermission,
  shellWebauthnCreate,
  shellWebauthnGet,
  shellMicStart,
  shellMicStop,
  shellMicCancel,
  shellMicProbe,
  onShellMicLevel,
} from './lib/shell-bridge'
export type {
  ColorTheme,
  LocalePreferences,
  ShellIdentity,
  ShellMicResult,
  ShellMicError,
} from './lib/shell-bridge'
export {
  createMicSessionHost,
  micDurationSecs,
  micFilenameForMime,
  startShellMicGuarded,
} from './lib/shell-mic-session'
export type {
  GuardedShellMicStart,
  MicSessionResult,
  MicSessionError,
  MicSessionState,
} from './lib/shell-mic-session'
export { cameraOpen } from './lib/shell-camera-session'
export type {
  CameraDevice,
  CameraError,
  CameraOpen,
  CameraOptions,
  CameraSession,
} from './lib/shell-camera-session'
export * as shellStorage from './lib/shell-storage'
export { useShellStorage } from './hooks/use-shell-storage'
export * from './lib/auth-endpoints'
export * from './lib/auth-manager'
export * as networkSignIn from './lib/network-sign-in'
export * from './lib/cookies'
export { connectionErrorMessage, extractStatus } from './lib/error-normalizer'
export * from './lib/handle-server-error'
export * from './lib/provider-name'
export * from './lib/network-setup'
export * from './lib/share'
export * from './lib/query-client'
export * from './lib/optimistic'
export * from './lib/undo'
export * from './lib/rank'
export * from './lib/request'
export * from './lib/utils'
export * from './lib/locale-format'
export * from './lib/diff-parser'
export * from './lib/diff-text'
export * from './lib/links'
export * from './lib/html'
export * from './hooks/use-links'
export * from './lib/rtl'
export * from './lib/chat-ui'
export * from './lib/places-api'
export * from './lib/attachment-utils'
export * from './lib/reorder'
export * from './lib/sequence'
export * from './lib/upload-slices'
export * from './lib/send-attachment-error'
export * from './lib/toast-utils'
export * from './lib/toast-action'
export * from './lib/permission-utils'
export * from './lib/change-detection'
export * from './lib/comment-tree'
export * from './lib/safe-navigation'
export * as push from './lib/push'

// Types
export type {
  PlaceData,
  PostData,
  PostEmoji,
  PostMedia,
  PostPerson,
  PostPoll,
  PhotonPlace,
} from './types/places'
export * from './types/settings'
export * from './types/users'
export * from './types/entity-object'

// Hooks
export * from './hooks/settings/use-preferences'
export * from './hooks/settings/use-system-settings'

// Error pages
export * from './features/errors/general-error'
export * from './features/errors/route-error'
export * from './features/errors/not-found-error'
export * from './features/errors/access-denied-error'

// Access control components
export * from './features/access'

// Connected accounts components
export * from './features/accounts'

// Server documents (rules / terms / privacy) renderer
export * from './features/document/document-page'
export * from './features/document/document-query'

// Custom icons
export { AssetImage, type AssetImageProps } from './components/asset-image'
export {
  carriedImage,
  useAssetImage,
  type AssetImageState,
} from './lib/shell-image'
