import {snapshot} from '../lib/store.js'
import {mcp} from '../lib/mcp.js'
const prod=process.env.VERCEL_ENV==='production'
export default mcp(snapshot(prod?'exist/pilot1.sqlite':'exist/preview1.sqlite'),prod&&process.env.OPEN_JOIN!=='0')
