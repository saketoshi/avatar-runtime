// 下書きのスキーマと規則が、見本を通し、悪い例を落とすかを確かめる。
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import Ajv from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

const root = new URL('../../design/', import.meta.url)
const read = p => JSON.parse(readFileSync(new URL(p, root), 'utf8'))
let failed = 0
const check = (ok, name) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'NG  ', name) }

const ajv = new Ajv({ strict: true, strictRequired: false, allErrors: true })
addFormats(ajv)
for (const file of readdirSync(new URL('fixtures/', root))) {
  const f = read('fixtures/' + file)
  const validate = ajv.compile(read('schemas/' + f.schema))
  check(validate(f.valid), `${f.schema}: 見本を通す`)
  for (const { why, change } of f.invalid) check(!validate({ ...f.valid, ...change }), `${f.schema}: 落とす（${why}）`)
}

const cedar = createRequire(import.meta.url)('@cedar-policy/cedar-wasm/nodejs')
const policies = readFileSync(new URL('policies/base.cedar', root), 'utf8')
const ent = (type, id) => ({ __entity: { type, id } })
const delegation = { active: true, actor: ent('Persona', 'a'), audience: ent('Service', 'mock-world'), actions: [ent('Action', 'world.choose')], not_before: 10, expires_at: 20 }
function decide(action, service, context) {
  const r = cedar.isAuthorized({
    principal: { type: 'Persona', id: 'a' }, action: { type: 'Action', id: action }, resource: { type: action === 'model.invoke' ? 'Provider' : 'Service', id: service },
    context, policies: { staticPolicies: policies }, entities: [],
  })
  // エラーは必ず拒否にする（ADR-0003）
  return r.type === 'success' && r.response.diagnostics.errors.length === 0 ? r.response.decision : 'deny'
}
const run = { control: 'running', now: 15, registered_provider: ent('Provider', 'mock') }
const cases = [
  ['発話は許可', 'allow', 'utterance', 'local', run],
  ['登録したモデルの呼び出しは許可', 'allow', 'model.invoke', 'mock', run],
  ['登録していないモデルは拒否', 'deny', 'model.invoke', 'other', run],
  ['停止中のモデル呼び出しは拒否', 'deny', 'model.invoke', 'mock', { ...run, control: 'stopped' }],
  ['別の人格の委任は使えない', 'deny', 'world.choose', 'mock-world', { ...run, delegation: { ...delegation, actor: ent('Persona', 'b') } }],
  ['委任なしの選択は拒否', 'deny', 'world.choose', 'mock-world', run],
  ['委任ありの選択は許可', 'allow', 'world.choose', 'mock-world', { ...run, delegation }],
  ['手元で休むのは委任なしで許可', 'allow', 'rest', 'local', run],
  ['Worldへ rest のまま送るのは拒否', 'deny', 'rest', 'mock-world', { ...run, delegation }],
  ['別の相手は拒否', 'deny', 'world.choose', 'other', { ...run, delegation }],
  ['委任にない操作は拒否', 'deny', 'mail.send', 'mock-world', { ...run, delegation }],
  ['期限ちょうどは拒否', 'deny', 'world.choose', 'mock-world', { ...run, now: 20, delegation }],
  ['開始前は拒否', 'deny', 'world.choose', 'mock-world', { ...run, now: 9, delegation }],
  ['取り消し後は拒否', 'deny', 'world.choose', 'mock-world', { ...run, delegation: { ...delegation, active: false } }],
  ['停止中は発話も拒否', 'deny', 'utterance', 'local', { ...run, control: 'stopped' }],
  ['停止の値を渡し忘れたら拒否', 'deny', 'utterance', 'local', { now: 15, registered_provider: ent('Provider', 'mock') }],
]
for (const [name, want, ...args] of cases) check(decide(...args) === want, `base.cedar: ${name}`)
console.log(failed ? `${failed}件失敗` : 'すべて期待どおり')
process.exit(failed ? 1 : 0)
