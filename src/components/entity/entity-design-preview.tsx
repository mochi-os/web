// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Live preview pane of the design editor for the object/class/field apps (crm,
// projects). It renders the real board and tree in `preview` mode, so what the
// editor shows is the same code the app ships rather than a mock of it.

import { useMemo, useState, useEffect } from 'react'
import { Trans } from '@lingui/react/macro'
import { ViewTabs } from '../view-tabs'
import { EntityBoardContainer } from './entity-board-container'
import { EntityContentScroller } from './entity-content-scroller'
import { EntityTreeView } from './entity-tree-view'
import type { EntityDesign, EntityObject } from '../../types/entity-object'

export interface EntityDesignPreviewProps<TObject extends EntityObject> {
  design: EntityDesign
  objects: TObject[]
  selectedClassId: string | null
  /**
   * The board takes its container id from the entity record and the tree from
   * the route, so they stay two props rather than one guessed-at id.
   */
  boardContainerId: string
  treeContainerId: string
  /** Namespace for the tree's persisted expand state ("crms", "projects"). */
  storagePrefix: string
  /** Readable-id prefix, when the app issues them. */
  prefix?: string
  fallbackTitle: (object: TObject) => string
}

export function EntityDesignPreview<TObject extends EntityObject>({
  design,
  objects,
  selectedClassId,
  boardContainerId,
  treeContainerId,
  storagePrefix,
  prefix,
  fallbackTitle,
}: EntityDesignPreviewProps<TObject>) {
  const [selectedViewId, setSelectedViewId] = useState<string | null>(
    design.views[0]?.id || null
  )

  // Sync to editor's class selection: pick the first view for that class
  useEffect(() => {
    if (!selectedClassId) return
    const match = design.views.find(
      (v) => v.classes.length === 0 || v.classes.includes(selectedClassId)
    )
    if (match) setSelectedViewId(match.id)
  }, [selectedClassId, design.views])

  // The view chosen, or the first while that one is gone: deleted in the
  // editor beside the preview, or replaced by an imported design. "No views"
  // only where the design has none.
  const selectedView =
    design.views.find((v) => v.id === selectedViewId) ?? design.views[0]

  // Filter objects to the view's classes (or show all if view has no class filter)
  const viewClasses = useMemo(() => selectedView?.classes || [], [selectedView])
  const classObjects = useMemo(
    () =>
      viewClasses.length > 0
        ? objects.filter((obj) => viewClasses.includes(obj.class))
        : objects,
    [objects, viewClasses]
  )

  const noop = () => {}

  return (
    <div className='h-full flex flex-col'>
      <div className='overflow-x-auto no-scrollbar border-b'>
        <div className='flex items-center px-4 py-2 min-w-max'>
          <ViewTabs
            variant='pill'
            views={design.views}
            activeViewId={selectedView?.id || ''}
            onViewChange={setSelectedViewId}
          />
        </div>
      </div>
      {selectedView ? (
        // The same scroller as the real page, so pinned columns and the
        // sticky header behave as they will once the design ships.
        <EntityContentScroller
          layout={selectedView.viewtype === 'board' ? 'board' : 'list'}
        >
          {selectedView.viewtype === 'board' ? (
            <EntityBoardContainer
              design={design}
              containerId={boardContainerId}
              fallbackTitle={fallbackTitle}
              objects={classObjects}
              statusField={selectedView.columns || ''}
              rowField={selectedView.rows || undefined}
              borderField={selectedView.border || undefined}
              viewFields={selectedView.fields}
              viewClasses={selectedView.classes}
              preview
            />
          ) : (
            <EntityTreeView
              design={design}
              containerId={treeContainerId}
              storagePrefix={storagePrefix}
              prefix={prefix}
              objects={classObjects}
              viewFields={selectedView.fields}
              viewShow={selectedView.show}
              viewClasses={selectedView.classes}
              statusField={selectedView.columns}
              borderField={selectedView.border || undefined}
              onCardClick={noop}
              preview
            />
          )}
        </EntityContentScroller>
      ) : (
        <div className='text-sm text-muted-foreground text-center py-8'>
          <Trans>No views</Trans>
        </div>
      )}
    </div>
  )
}
