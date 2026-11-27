import { createRoot } from 'react-dom/client'
import '../common/output.css'
import { OutputApp } from './OutputApp'

createRoot(document.getElementById('root')!).render(<OutputApp kind="audience" />)
