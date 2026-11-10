import { createRoot } from 'react-dom/client'
import { MarkdownDisplay } from '../../../src/MarkdownDisplay'

document.body.style.margin = '16px'
const root = document.getElementById('source')!
root.style.font = '16px/1.5 sans-serif'
createRoot(root).render(<MarkdownDisplay source={`短公式 $x_1^2$ 仍在正文中。\n\n长公式 $\\frac{${'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(3)}}{x}$ 完整结尾。`} />)