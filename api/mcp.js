import {hosted} from '../lib/journal.js'
import {mcp} from '../lib/mcp.js'
export default mcp(hosted(),process.env.VERCEL_ENV==='production')
