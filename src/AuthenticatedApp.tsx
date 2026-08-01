import './pdfRuntimeCompat'
import './index.css'
import App from './App'

export default function AuthenticatedApp({ initialAccessUnlocked }: { initialAccessUnlocked: boolean }) {
  return <App initialAccessUnlocked={initialAccessUnlocked} />
}
