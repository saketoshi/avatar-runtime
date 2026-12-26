// Checks that the draft schemas and rules pass the samples and fail the bad examples.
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
  check(validate(f.valid), `${f.schema}: passes the sample`)
  for (const { why, change } of f.invalid) check(!validate({ ...f.valid, ...change }), `${f.schema}: fails (${why})`)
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
  // Errors always mean rejection (ADR-0003)
  return r.type === 'success' && r.response.diagnostics.errors.length === 0 ? r.response.decision : 'deny'
}
const run = { control: 'running', now: 15, registered_provider: ent('Provider', 'mock') }
const cases = [
  ['speech is permitted', 'allow', 'utterance', 'local', run],
  ['calling a registered model is permitted', 'allow', 'model.invoke', 'mock', run],
  ['an unregistered model is denied', 'deny', 'model.invoke', 'other', run],
  ['a model call while stopped is denied', 'deny', 'model.invoke', 'mock', { ...run, control: 'stopped' }],
  ['another personality\'s delegation cannot be used', 'deny', 'world.choose', 'mock-world', { ...run, delegation: { ...delegation, actor: ent('Persona', 'b') } }],
  ['a choice without delegation is denied', 'deny', 'world.choose', 'mock-world', run],
  ['a choice with delegation is permitted', 'allow', 'world.choose', 'mock-world', { ...run, delegation }],
  ['resting locally is permitted without delegation', 'allow', 'rest', 'local', run],
  ['sending rest as is to World is denied', 'deny', 'rest', 'mock-world', { ...run, delegation }],
  ['a different party is denied', 'deny', 'world.choose', 'other', { ...run, delegation }],
  ['an operation not in the delegation is denied', 'deny', 'mail.send', 'mock-world', { ...run, delegation }],
  ['exactly at expiry is denied', 'deny', 'world.choose', 'mock-world', { ...run, now: 20, delegation }],
  ['before the start is denied', 'deny', 'world.choose', 'mock-world', { ...run, now: 9, delegation }],
  ['after revocation is denied', 'deny', 'world.choose', 'mock-world', { ...run, delegation: { ...delegation, active: false } }],
  ['speech too is denied while stopped', 'deny', 'utterance', 'local', { ...run, control: 'stopped' }],
  ['forgetting to pass the stop value is denied', 'deny', 'utterance', 'local', { now: 15, registered_provider: ent('Provider', 'mock') }],
]
for (const [name, want, ...args] of cases) check(decide(...args) === want, `base.cedar: ${name}`)
console.log(failed ? `${failed} failed` : 'all as expected')
process.exit(failed ? 1 : 0)
