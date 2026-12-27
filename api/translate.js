import {hosted,database} from '../lib/journal.js'
import {handler,translator,postgresCache} from '../lib/translate.js'
const table=process.env.VERCEL_ENV==='production'?'translations':'translations_preview'
export default handler(translator(hosted(),postgresCache(database(),table)))
