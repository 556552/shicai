import './pdfRuntimeCompat'
import './index.css'
import App from './App'
import { WorkflowLauncherProvider } from './modules/workflowLauncher'

export default function AuthenticatedApp() {
  return <WorkflowLauncherProvider><App /></WorkflowLauncherProvider>
}
