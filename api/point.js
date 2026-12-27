import {hosted} from '../lib/journal.js'
import {handler} from '../lib/http.js'
import {domain} from '../lib/point.js'
import {passes} from '../lib/passes.js'
const prod=process.env.VERCEL_ENV==='production'
export default handler(hosted(),prod?domain:'preview',prod?passes:[],prod)
