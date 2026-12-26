import {snapshot} from '../lib/store.js'
import {handler} from '../lib/http.js'
import {domain} from '../lib/point.js'
const prod=process.env.VERCEL_ENV==='production'
export default handler(snapshot(prod?'exist/pilot1.sqlite':'exist/preview1.sqlite'),prod?domain:'preview',[],prod&&process.env.OPEN_JOIN!=='0',true)
