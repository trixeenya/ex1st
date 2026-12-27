import {hosted} from '../lib/journal.js'
import {handler,driver} from '../lib/storage.js'
export default handler(driver(),hosted())
