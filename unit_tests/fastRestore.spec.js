const winston = require('./config/winston_test.js')
winston.info({message: 'FILE: fastRestore.spec.js'});
const path = require('path');
const expect = require('chai').expect;
const cbusLib = require('cbuslibrary')
const utils = require('./../VLCB-server/utilities.js');

// [KeithB 2026-12-07] restore tests against a simulated module. Each test drives the admin
// node the way the restore dialog does (NNCLR, then every EV with reLoad false, then a
// reset) and checks the module's own event table ends up exactly as in the backup.

const testSystemDirectory = "./unit_tests/test_output"
const testUserConfigPath = "./unit_tests/test_output/test_user"
const logsPath = path.join(process.cwd(), "unit_tests", "logs")
const config = require('../VLCB-server/configuration.js')(testSystemDirectory, logsPath)
config.singleUserDirectory = testUserConfigPath
config.currentUserDirectory = config.singleUserDirectory
config.setCurrentLayoutFolder()

const node = require('./../VLCB-server/mergAdminNode.js')(config)
const simModule = require('./sim_vlcbModule.js')

const NODE = 300
const NUM_EVS = 24

// a backup: some events use the first few EVs, with zeros between and after
function makeBackup(events) {
  let backup = {}
  for (let e = 1; e <= events; e++) {
    let id = '0' + (100 + e).toString(16).toUpperCase().padStart(3, '0') + e.toString(16).toUpperCase().padStart(4, '0')
    let evs = {}
    let used = (e * 5) % NUM_EVS
    for (let i = 1; i <= NUM_EVS; i++) {
      evs[i] = ((i <= used) && (i % 3 != 0)) ? ((e * 7 + i) % 255) + 1 : 0
    }
    backup[id] = evs
  }
  // an event whose EVs are all 0 still has to be created
  let evs = {}
  for (let i = 1; i <= NUM_EVS; i++) { evs[i] = 0 }
  backup['01FF0099'] = evs
  return backup
}

async function restore(backup, options) {
  let clear = (options.clear != undefined) ? options.clear : true
  if (clear) {
    await node.delete_all_events(NODE)
    await utils.sleep(50)
  }
  for (let id in backup) {
    for (let i in backup[id]) {
      node.event_teach_by_identifier(NODE, id, i, backup[id][i], false)
    }
  }
  await utils.sleep(20)
  await node.reset_node(NODE)
  while (node.CBUS_Queue.length > 0) { await utils.sleep(5) }
  await utils.sleep(50)
}

function setupNode(vlcb) {
  node.createNodeConfig(NODE, true)
  node.nodeConfig.nodes[NODE].parameters[5] = NUM_EVS
  node.nodeConfig.nodes[NODE].VLCB = vlcb
}

function expectTableMatches(sim, backup) {
  for (let id in backup) {
    expect(sim.table[id], `event ${id} missing`).to.not.equal(undefined)
    for (let i = 1; i <= NUM_EVS; i++) {
      expect(sim.table[id][i], `event ${id} EV${i}`).to.equal(backup[id][i])
    }
  }
  expect(Object.keys(sim.table).length).to.equal(Object.keys(backup).length)
}

function count(sim, mnemonic) { return sim.sent.filter((m) => m.mnemonic == mnemonic).length }

describe('fast restore tests', function(){
  this.timeout(60000)
  let sim = null

  before(async function() {
    node.inUnitTest = true
    node.connectionDetails = {FCU_Compatibility: true}
  })
  afterEach(function() { if (sim) { sim.dispose(); sim = null } })
  after(function() { node.dispose() })

  it('VLCBlib-style module: zeros skipped, learn mode once per event, table exact', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0})
    setupNode(true)
    let backup = makeBackup(12)
    await restore(backup, {})
    expectTableMatches(sim, backup)
    let s = node.restoreLastSession
    expect(s.zeroFill).to.equal(true)
    expect(s.learnOnce).to.equal(true)
    expect(s.stats.skipped).to.be.greaterThan(0)
    expect(s.stats.unresolved).to.equal(0)
    expect(s.stats.mismatched).to.equal(0)      // right first time, no repairs needed
    let totalEVs = 12 * NUM_EVS
    expect(count(sim, 'EVLRN')).to.be.lessThan(totalEVs / 2)
    expect(sim.fcuCompatible).to.equal(true)    // put back as the layout has it
  })

  it('parameter 5 not known (as after a reset): the probe asks the module for the EV count', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0})
    setupNode(true)
    delete node.nodeConfig.nodes[NODE].parameters[5]
    let backup = makeBackup(6)
    await restore(backup, {})
    expectTableMatches(sim, backup)
    expect(node.restoreLastSession.zeroFill).to.equal(true)
    expect(node.restoreLastSession.stats.skipped).to.be.greaterThan(0)
  })

  it('module that starts new events at 0xFF: nothing skipped, table exact', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0xFF})
    setupNode(true)
    let backup = makeBackup(8)
    await restore(backup, {})
    expectTableMatches(sim, backup)
    expect(node.restoreLastSession.zeroFill).to.equal(false)
    expect(node.restoreLastSession.stats.skipped).to.equal(0)
  })

  it('module that leaves learn mode after each EVLRN: falls back, table exact', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0, leavesLearnAfterEVLRN: true})
    setupNode(true)
    let backup = makeBackup(8)
    await restore(backup, {})
    expectTableMatches(sim, backup)
    expect(node.restoreLastSession.learnOnce).to.equal(false)
  })

  it('module with no WRACK: table exact', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0, sendWrack: false})
    setupNode(true)
    let backup = makeBackup(8)
    await restore(backup, {})
    expectTableMatches(sim, backup)
  })

  it('lost EVLRNs are found on read-back and rewritten', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0, dropEVLRN: 9})
    setupNode(true)
    let backup = makeBackup(10)
    await restore(backup, {})
    // the probe event's first EV may be the one lost; everything must still end right
    expectTableMatches(sim, backup)
    expect(node.restoreLastSession.stats.mismatched).to.be.greaterThan(0)
    expect(node.restoreLastSession.stats.unresolved).to.equal(0)
  })

  it('an EV the module will not store is reported', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0, rejectIndex: 2})
    setupNode(true)
    node.cbusErrors = {}
    let backup = makeBackup(4)
    await restore(backup, {})
    expect(node.restoreLastSession.stats.unresolved).to.be.greaterThan(0)
    expect(node.cbusErrors[NODE + '-restore']).to.not.equal(undefined)
  })

  it('restore without clearing first (retain_events): zeros are written', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0})
    setupNode(true)
    // the module already has these events with other values
    let backup = makeBackup(4)
    for (let id in backup) { sim.table[id] = new Array(NUM_EVS + 1).fill(77) }
    node.restoreClearTime[NODE] = undefined
    await restore(backup, {clear: false})
    expectTableMatches(sim, backup)
    expect(node.restoreLastSession.stats.skipped).to.equal(0)
  })

  it('NV count not known (as after a reset): it is asked for, then the NVs are read', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, numberOfNVs: 4})
    setupNode(false)
    delete node.nodeConfig.nodes[NODE].parameters[6]
    await node.request_all_node_variables(NODE)
    await utils.sleep(100)
    while (node.CBUS_Queue.length > 0) { await utils.sleep(5) }
    await utils.sleep(50)
    expect(node.nodeConfig.nodes[NODE].parameters[6]).to.equal(4)
    expect(count(sim, 'NVRD')).to.equal(4)
    expect(node.nodeConfig.nodes[NODE].nodeVariables[4]).to.equal(104)
  })

  it('legacy CBUS node: exactly the old NNLRN/EVLRN/NNULN per EV, nothing else', async function () {
    sim = simModule(config.eventBus, {nodeNumber: NODE, numberOfEVs: NUM_EVS, fill: 0})
    setupNode(false)
    let backup = makeBackup(3)
    await restore(backup, {})
    let totalEVs = Object.keys(backup).length * NUM_EVS
    expect(count(sim, 'EVLRN')).to.equal(totalEVs)
    expect(count(sim, 'NNLRN')).to.equal(totalEVs + 1)    // + the one before NNCLR
    expect(count(sim, 'NNULN')).to.equal(totalEVs + 1)
    expect(count(sim, 'REQEV')).to.equal(0)
    expect(count(sim, 'MODE')).to.equal(0)
    expectTableMatches(sim, backup)
  })
})
