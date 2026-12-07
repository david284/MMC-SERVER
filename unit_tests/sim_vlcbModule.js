'use strict';
// [KeithB 2026-12-07] a simulated module for restore tests: keeps its own event table and
// answers NNLRN/NNULN/NNCLR/EVLRN/REQEV/MODE. Options make it behave like different firmware.
const cbusLib = require('cbuslibrary')

class simModule {
  constructor(eventBus, options) {
    this.eventBus = eventBus
    this.nodeNumber = options.nodeNumber
    this.numberOfEVs = options.numberOfEVs
    this.fill = (options.fill != undefined) ? options.fill : 0          // what untaught EVs of a new event hold
    this.sendWrack = (options.sendWrack != undefined) ? options.sendWrack : true
    this.leavesLearnAfterEVLRN = options.leavesLearnAfterEVLRN || false
    this.dropEVLRN = options.dropEVLRN || 0           // ignore every Nth EVLRN
    this.rejectIndex = options.rejectIndex || null    // an EV index this firmware won't store
    this.writeDelay = options.writeDelay || 0         // ms before WRACK, as a flash write takes
    this.fcuCompatible = (options.fcuCompatible != undefined) ? options.fcuCompatible : true
    this.numberOfNVs = options.numberOfNVs || 4
    this.table = {}
    this.inLearn = false
    this.evlrnCount = 0
    this.sent = []
    this.handler = (data) => this.receive(cbusLib.decode(data))
    eventBus.on('GRID_CONNECT_SEND', this.handler)
  }
  dispose() { this.eventBus.removeListener('GRID_CONNECT_SEND', this.handler) }
  reply(msg) { setImmediate(() => this.eventBus.emit('GRID_CONNECT_RECEIVE', msg)) }
  eventIdentifier(msg) {
    return msg.nodeNumber.toString(16).toUpperCase().padStart(4, '0') + msg.eventNumber.toString(16).toUpperCase().padStart(4, '0')
  }
  receive(msg) {
    this.sent.push(msg)
    switch (msg.mnemonic) {
      case 'RQNPN':
        if ((msg.nodeNumber == this.nodeNumber) && (msg.parameterIndex == 6)) {
          this.reply(cbusLib.encodePARAN(this.nodeNumber, 6, this.numberOfNVs))
        }
        break
      case 'NVRD':
        if ((msg.nodeNumber == this.nodeNumber) && (msg.nodeVariableIndex >= 1) && (msg.nodeVariableIndex <= this.numberOfNVs)) {
          this.reply(cbusLib.encodeNVANS(this.nodeNumber, msg.nodeVariableIndex, 100 + msg.nodeVariableIndex))
        }
        break
      case 'NNLRN': this.inLearn = (msg.nodeNumber == this.nodeNumber); break
      case 'NNULN': if (msg.nodeNumber == this.nodeNumber) { this.inLearn = false }; break
      case 'MODE':
        if ((msg.nodeNumber == this.nodeNumber) || (msg.nodeNumber == 0)) {
          if (msg.ModeNumber == 0x11) { this.fcuCompatible = false }
          if (msg.ModeNumber == 0x10) { this.fcuCompatible = true }
        }
        break
      case 'NNCLR':
        if ((msg.nodeNumber == this.nodeNumber) && this.inLearn) {
          this.table = {}
          if (this.sendWrack) { this.reply(cbusLib.encodeWRACK(this.nodeNumber)) }
        }
        break
      case 'EVLRN': {
        if (!this.inLearn) { break }
        this.evlrnCount++
        if (this.dropEVLRN && (this.evlrnCount % this.dropEVLRN == 0)) { break }   // lost on the bus
        let index = msg.eventVariableIndex
        if ((index < 1) || (index > this.numberOfEVs) || (index === this.rejectIndex)) {
          this.reply(cbusLib.encodeCMDERR(this.nodeNumber, 6))
          break
        }
        let id = this.eventIdentifier(msg)
        if (this.table[id] == undefined) {
          this.table[id] = new Array(this.numberOfEVs + 1).fill(this.fill)
        }
        this.table[id][index] = msg.eventVariableValue
        if (this.sendWrack) {
          let wrack = cbusLib.encodeWRACK(this.nodeNumber)
          if (this.writeDelay) { setTimeout(() => this.eventBus.emit('GRID_CONNECT_RECEIVE', wrack), this.writeDelay) } else { this.reply(wrack) }
        }
        if (this.leavesLearnAfterEVLRN) { this.inLearn = false }
        break
      }
      case 'REQEV': {
        if (!this.inLearn) { break }
        let id = this.eventIdentifier(msg)
        let evs = this.table[id]
        if (evs == undefined) { this.reply(cbusLib.encodeCMDERR(this.nodeNumber, 5)); break }
        if (msg.eventVariableIndex == 0) {
          this.reply(cbusLib.encodeEVANS(msg.nodeNumber, msg.eventNumber, 0, this.numberOfEVs))
          if (!this.fcuCompatible) {
            for (let i = 1; i <= this.numberOfEVs; i++) {
              this.reply(cbusLib.encodeEVANS(msg.nodeNumber, msg.eventNumber, i, evs[i]))
            }
          }
        } else if (msg.eventVariableIndex <= this.numberOfEVs) {
          this.reply(cbusLib.encodeEVANS(msg.nodeNumber, msg.eventNumber, msg.eventVariableIndex, evs[msg.eventVariableIndex]))
        } else {
          this.reply(cbusLib.encodeCMDERR(this.nodeNumber, 6))
        }
        break
      }
      default:
    }
  }
}
module.exports = (eventBus, options) => new simModule(eventBus, options)
