import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { AppleDesktopWidget, type WidgetSize } from '../ui/AppleDesktopWidget'
import { KnowledgeUniverse3D } from '../ui/KnowledgeUniverse3D'
import { DialogPortal } from '../ui/DialogPortal'
import { NativeDialog } from '../ui/NativeDialog'
import { NativeSegmentedControl } from '../ui/NativeSegmentedControl'

export type AppleWidgetPreviewDialogProps = {
  open: boolean
  onClose: () => void
}

const SIZE_OPTIONS: Array<{ label: string; value: WidgetSize }> = [
  { label: 'Small (160×160)', value: 'small' },
  { label: 'Medium (340×160)', value: 'medium' },
  { label: 'Large (340×340)', value: 'large' },
]

export function AppleWidgetPreviewDialog({ open, onClose }: AppleWidgetPreviewDialogProps) {
  const [size, setSize] = useState<WidgetSize>('medium')
  const [progress, setProgress] = useState(75)

  if (!open) return null

  return (
    <DialogPortal>
      <NativeDialog
        className="apple-widget-preview-dialog"
        description="选择尺寸后可预览桌面挂件与 3D 星空。"
        eyebrow="Apple HIG (macOS Sequoia / iOS 18)"
        label="桌面 Widget 挂件与 3D 星空测试工坊"
        onClose={onClose}
        overlayClassName="apple-widget-preview-overlay"
        title="桌面 Widget 挂件与 3D 星空测试工坊"
      >
        <div className="apple-widget-preview-body">
          <div className="apple-widget-preview-toolbar">
            <label className="apple-widget-preview-label">
              <Sparkles size={14} />
              <span>选择 Widget 挂件尺寸：</span>
            </label>
            <NativeSegmentedControl
              label="Widget 尺寸选择"
              options={SIZE_OPTIONS}
              value={size}
              onChange={setSize}
            />
          </div>

          <div className="apple-widget-display-canvas">
            <div className="apple-widget-stage">
              <AppleDesktopWidget
                size={size}
                title="今日随机灵感闪卡"
                content="真正有价值的思想，往往诞生于跨学科概念的无规则碰撞。"
                progressPercentage={progress}
                onRefresh={() => {
                  setProgress((prev) => (prev >= 100 ? 25 : prev + 25))
                }}
                onComplete={() => {
                  setProgress(100)
                }}
              />
            </div>

            <div className="apple-widget-universe-stage">
              <KnowledgeUniverse3D />
            </div>
          </div>
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}
