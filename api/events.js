import {snapshot} from '../lib/store.js'
import {gallery} from '../lib/gallery.js'
export default gallery(snapshot(process.env.VERCEL_ENV==='production'?'exist/pilot1.sqlite':'exist/preview1.sqlite'),true)
