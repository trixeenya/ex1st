import {snapshot} from '../lib/store.js'
import {handler,driver} from '../lib/storage.js'
const prod=process.env.VERCEL_ENV==='production'
export default handler(driver(),snapshot(prod?'exist/pilot1.sqlite':'exist/preview1.sqlite'))