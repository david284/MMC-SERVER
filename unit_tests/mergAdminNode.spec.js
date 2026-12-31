const winston = require('./config/winston_test.js')
winston.info({message: 'FILE: mergAdminNode.spec.js'});
const path = require('path');
const expect = require('chai').expect;
const itParam = require('mocha-param');
const test_utils = require("./test-utilities.js")

const cbusLib = require('cbuslibrary')
const utils = require('./../VLCB-server/utilities.js');

// Scope:
// variables declared outside of the class are 'global' to this module only
// callbacks need a bind(this) option to allow access to the class members
// let has block scope (or global if top level)
// var has function scope (or global if top level)
// const has block scope (like let), but can't be changed through reassigment or redeclared

const testSystemDirectory = "./unit_tests/test_output"
const testUserConfigPath = "./unit_tests/test_output/test_user"
const logsPath = path.join(process.cwd(), "unit_tests", "logs")
const config = require('../VLCB-server/configuration.js')(testSystemDirectory, logsPath)
// override direectories set in configuration constructor
config.singleUserDirectory = testUserConfigPath
config.currentUserDirectory = config.singleUserDirectory

// set config items
config.setCurrentLayoutFolder() // use default layout

const mock_messageRouter = require('./mock_messageRouter')(config)
const node = require('./../VLCB-server/mergAdminNode.js')(config)

var nodeTraffic = []
node.on('nodeTraffic', function (data) {
  nodeTraffic.push(data)
  //winston.debug({message: `mergAdminNode test: nodeTraffic:  ${JSON.stringify(data)}`})
})


describe('mergAdminNode tests', function(){

	before(async function() {
		winston.info({message: ' '});
		winston.info({message: '================================================================================'});
    //                      12345678901234567890123456789012345678900987654321098765432109876543210987654321
		winston.info({message: '----------------------------- mergAdminNode tests ------------------------------'});
		winston.info({message: '================================================================================'});
		winston.info({message: ' '});
    await utils.sleep(100)    

    node.inUnitTest = true
    //
    test_utils.create_test_MDF_files(config)
	});

	beforeEach(function() {
   		winston.info({message: ' '});   // blank line to separate tests
      mock_messageRouter.messagesIn = []
      nodeTraffic=[]
      node.inUnitTest=true
  });

	after(function() {
 		winston.info({message: ' '});   // blank line to separate tests
    node.dispose()
	});																										

	afterEach(function() {
 		winston.info({message: ' '});   // blank line to separate tests
 		winston.info({message: ' '});   // blank line to separate tests
	});																										

  function GetTestCase_nodeNumber() {
    var arg1, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {arg1 = 0}
      if (a == 2) {arg1 = 1}
      if (a == 3) {arg1 = 65535}
      testCases.push({'nodeNumber':arg1});
    }
    return testCases;
  }

  async function waitForCBUSMessages(expectedCount, timeoutMs = 2000) {
    const timeout = Date.now() + timeoutMs
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < expectedCount) && Date.now() < timeout) {
      await utils.sleep(1)
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn.length).to.equal(expectedCount)
  }

  async function waitForMinimumCBUSMessages(expectedCount, timeoutMs = 2000) {
    const timeout = Date.now() + timeoutMs
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < expectedCount) && Date.now() < timeout) {
      await utils.sleep(1)
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn.length).to.be.at.least(expectedCount)
  }

  it("gridConnectReceiveHandler waits for action processing", async function () {
    const originalActionMessage = node.action_message
    let resolveAction
    let signalActionStarted
    const actionStarted = new Promise((resolve) => {
      signalActionStarted = resolve
    })

    node.action_message = function () {
      signalActionStarted()
      return new Promise((resolve) => {
        resolveAction = resolve
      })
    }

    let handlerCompleted = false
    const handlerPromise = node.gridConnectReceiveHandler(":SB780N0D;")
    handlerPromise.then(() => {
      handlerCompleted = true
    })

    try {
      await actionStarted
      await Promise.resolve()
      expect(handlerCompleted).to.equal(false)

      resolveAction()
      await handlerPromise
    } finally {
      if (resolveAction) {
        resolveAction()
      }
      node.action_message = originalActionMessage
    }
  })

  it("processes incoming CBUS messages sequentially", async function () {
    const originalActionMessage = node.action_message
    let resolveFirstAction
    let signalFirstActionStarted
    const firstActionStarted = new Promise((resolve) => {
      signalFirstActionStarted = resolve
    })
    let actionCount = 0

    node.action_message = function () {
      actionCount++
      if (actionCount == 1) {
        signalFirstActionStarted()
        return new Promise((resolve) => {
          resolveFirstAction = resolve
        })
      }
      return Promise.resolve()
    }

    const firstHandler = node.gridConnectReceiveHandler(":SB780N0D;")
    await firstActionStarted
    const secondHandler = node.gridConnectReceiveHandler(":SB780N0D;")

    try {
      await Promise.resolve()
      expect(actionCount).to.equal(1)

      resolveFirstAction()
      await Promise.all([firstHandler, secondHandler])
      expect(actionCount).to.equal(2)
    } finally {
      if (resolveFirstAction) {
        resolveFirstAction()
      }
      await Promise.allSettled([firstHandler, secondHandler])
      node.action_message = originalActionMessage
    }
  })

  it("continues CBUS processing after an action fails", async function () {
    const originalActionMessage = node.action_message
    let rejectFirstAction
    let signalFirstActionStarted
    const firstActionStarted = new Promise((resolve) => {
      signalFirstActionStarted = resolve
    })
    let actionCount = 0

    node.action_message = function () {
      actionCount++
      if (actionCount == 1) {
        signalFirstActionStarted()
        return new Promise((resolve, reject) => {
          rejectFirstAction = reject
        })
      }
      return Promise.resolve()
    }

    const firstHandler = node.gridConnectReceiveHandler(":SB780N0D;")
    await firstActionStarted
    const secondHandler = node.gridConnectReceiveHandler(":SB780N0D;")

    try {
      await Promise.resolve()
      expect(actionCount).to.equal(1)

      rejectFirstAction(new Error("action failed"))
      await Promise.all([firstHandler, secondHandler])
      expect(actionCount).to.equal(2)
    } finally {
      if (rejectFirstAction) {
        rejectFirstAction(new Error("action failed"))
      }
      await Promise.allSettled([firstHandler, secondHandler])
      node.action_message = originalActionMessage
    }
  })

  itParam("accepts only complete standard GridConnect message lengths ${JSON.stringify(value)}", [
    {encoded: ':SB780N0D;', valid: true},
    {encoded: ':SB780N;', valid: false},
    {encoded: ':SB780N0D', valid: false},
    {encoded: 'SB780N0D;', valid: false},
    {encoded: ':SB780N5001;', valid: false}
  ], function (value) {
    const decoded = cbusLib.decode(value.encoded)
    expect(node.isMessageValid(decoded)).to.equal(value.valid)
  })

  it("recovers from malformed GridConnect input before the next valid message", async function () {
    const originalActionMessage = node.action_message
    let actionCount = 0
    node.action_message = async function () {
      actionCount++
    }

    try {
      await node.processGridConnectMessage(':S;')
      await node.processGridConnectMessage(':SB780N0D;')
      expect(actionCount).to.equal(1)
    } finally {
      node.action_message = originalActionMessage
    }
  })

  function GetTestCase_events_with_type() {
    var arg1, arg2, arg3, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {arg1 = 1, arg3="long"}
      if (a == 2) {arg1 = 65535, arg3 = 'long'}
      if (a == 3) {arg1 = 65535, arg3 = 'short'}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {arg2 = 0}
        if (b == 2) {arg2 = 1}
        if (b == 3) {arg2 = 65535}
        testCases.push({'nodeNumber':arg1, 'eventNumber': arg2, 'type': arg3});
      }
    }
    return testCases;
  }
  
  function GetTestCase_eventIdentifier() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {arg1 = 0}
      if (a == 2) {arg1 = 1}
      if (a == 3) {arg1 = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {arg2 = '00000001'}
        if (b == 2) {arg2 = '00010002'}
        if (b == 3) {arg2 = 'FFFFFFFF'}
        testCases.push({'nodeNumber':arg1, 'eventIdentifier': arg2});
      }
    }
    return testCases;
  }

  function GetTestCase_eventIndex() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {arg1 = 0}
      if (a == 2) {arg1 = 1}
      if (a == 3) {arg1 = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {arg2 = 1}
        if (b == 2) {arg2 = 2}
        if (b == 3) {arg2 = 255}
        testCases.push({'nodeNumber':arg1, 'eventIndex': arg2});
      }
    }
    return testCases;
  }

  function GetTestCase_session() {
    var arg1, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {arg1 = 0}
      if (a == 2) {arg1 = 1}
      if (a == 3) {arg1 = 255}
      testCases.push({'session':arg1});
    }
    return testCases;
  }
  

  //****************************************************************************************** */
  //
  // Actual tests after here...
  //
  //****************************************************************************************** */  

  //****************************************************************************************** */
  // outgoing messages
  //****************************************************************************************** */
  
  // 0x0D QNN
  //
  it("query_all_nodes test ", async function () {
    winston.info({message: 'unit_test: BEGIN query_all_nodes test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.query_all_nodes()
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('QNN')
    winston.info({message: 'unit_test: END query_all_nodes test'});
  })

  // 0x11 RQMN
  // see RQNN

  // 0x42 sendSNN
  //
  itParam("sendSNN test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN sendSNN test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendSNN(value.nodeNumber)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('SNN')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    winston.info({message: 'unit_test: END sendSNN test'});
  })

  // 0x5D sendENUM
  //
  itParam("sendENUM test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN sendENUM test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendENUM(value.nodeNumber)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('ENUM')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    winston.info({message: 'unit_test: END sendENUM test'});
  })

  // 0x5E sendNNRST
  //
  itParam("sendNNRST test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN sendNNRST test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendNNRST(value.nodeNumber)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NNRST')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    winston.info({message: 'unit_test: END sendNNRST test'});
  })

  // 0x73 sendRQNPN
  //
  it("sendRQNPN test", async function () {
    winston.info({message: 'unit_test: BEGIN sendRQNPN test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendRQNPN(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].parameterIndex).to.equal(2)
    winston.info({message: 'unit_test: END sendRQNPN test'});
  })

  // 0x75 sendCANID
  //
  it("sendCANID test", async function () {
    winston.info({message: 'unit_test: BEGIN sendCANID test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendCANID(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('CANID')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].CAN_ID).to.equal(2)
    winston.info({message: 'unit_test: END sendCANID test'});
  })

  // 0x75 sendRQSD
  //
  it("sendRQSD test", async function () {
    winston.info({message: 'unit_test: BEGIN sendRQSD test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendRQSD(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('RQSD')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].ServiceIndex).to.equal(2)
    winston.info({message: 'unit_test: END sendRQSD test'});
  })

  // 0x87 sendRDGN
  //
  it("sendRDGN test", async function () {
    winston.info({message: 'unit_test: BEGIN sendRDGN test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendRDGN(1, 2, 3)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('RDGN')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].ServiceIndex).to.equal(2)
    expect(mock_messageRouter.messagesIn[0].DiagnosticCode).to.equal(3)
    winston.info({message: 'unit_test: END sendRDGN test'});
  })

  // 0x90 sendACON
  //
  it("sendACON test", async function () {
    winston.info({message: 'unit_test: BEGIN sendACON test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendACON(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('ACON')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].eventNumber).to.equal(2)
    winston.info({message: 'unit_test: END sendACON test'});
  })

  // 0x91 sendACOF
  //
  it("sendACOF test", async function () {
    winston.info({message: 'unit_test: BEGIN sendACOF test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendACOF(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('ACOF')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].eventNumber).to.equal(2)
    winston.info({message: 'unit_test: END sendACOF test'});
  })

  // 0x96 sendNVSET
  //
  it("sendNVSET test", async function () {
    winston.info({message: 'unit_test: BEGIN sendNVSET test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendNVSET(1, 2, 3)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NVSET')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].nodeVariableIndex).to.equal(2)
    expect(mock_messageRouter.messagesIn[0].nodeVariableValue).to.equal(3)
    winston.info({message: 'unit_test: END sendNVSET test'});
  })

  // 0x98 sendASON
  //
  it("sendASON test", async function () {
    winston.info({message: 'unit_test: BEGIN sendASON test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendASON(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('ASON')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].deviceNumber).to.equal(2)
    winston.info({message: 'unit_test: END sendASON test'});
  })

  // 0x99 sendASOF
  //
  it("sendASOF test", async function () {
    winston.info({message: 'unit_test: BEGIN sendASOF test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendASOF(1, 2)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('ASOF')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].deviceNumber).to.equal(2)
    winston.info({message: 'unit_test: END sendASOF test'});
  })

  // 0x9C sendREVAL
  //
  it("sendREVAL test", async function () {
    winston.info({message: 'unit_test: BEGIN sendREVAL test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.sendREVAL(1, 2, 3)
    await waitForCBUSMessages(1)
    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[0])}`});
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(1)
    expect(mock_messageRouter.messagesIn[0].eventIndex).to.equal(2)
    expect(mock_messageRouter.messagesIn[0].eventVariableIndex).to.equal(3)
    winston.info({message: 'unit_test: END sendREVAL test'});
  })

  //****************************************************************************************** */
  //****************************************************************************************** */
  // incoming messages
  //****************************************************************************************** */
  //****************************************************************************************** */

/*
  // 0x23 DKEEP
  //
  itParam("DKEEP test ${JSON.stringify(value)}", GetTestCase_session(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN DKEEP test ' + JSON.stringify(value)});
    var testMessage = cbusLib.encodeDKEEP(value.session)
    mock_messageRouter.messagesIn = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      var result = mock_messageRouter.messagesIn[0]
      winston.info({message: 'unit_test: result ' + JSON.stringify(result)});
      expect(result.mnemonic).to.equal("QLOC")
      expect(result.session).to.equal(value.session)
      winston.info({message: 'unit_test: END DKEEP test'});
			done();
		}, 50);
  })
*/

  // 0x50 RQNN
  //
  itParam("RQNN test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN RQNN test ' + JSON.stringify(value)});
    var testMessage = cbusLib.encodeRQNN(value.nodeNumber)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      for (let i = 0; i < nodeTraffic.length; i++) {
        winston.info({message: 'unit_test: nodeTraffic: ' + JSON.stringify(nodeTraffic[i])});
      }
      expect(nodeTraffic[0].json.mnemonic).to.equal("RQNN")
      let found_RQMN = false
      let found_RQNP = false
      for (let index in nodeTraffic) {
        if (nodeTraffic[index].json.mnemonic == "RQMN"){ found_RQMN = true }
        if (nodeTraffic[index].json.mnemonic == "RQNP"){ found_RQNP = true }
      }
      expect(found_RQMN).to.equal(true)
      expect(found_RQNP).to.equal(true)
      expect(node.rqnnPreviousNodeNumber).to.equal(value.nodeNumber)
      winston.info({message: 'unit_test: END RQNN test'});
			done();
		}, 300);
  })


  // 0x59 WRACK
  //
  itParam("WRACK test ${JSON.stringify(value)}", GetTestCase_session(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN WRACK test ' + JSON.stringify(value)});
    var testMessage = cbusLib.encodeWRACK(1)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("WRACK")
      winston.info({message: 'unit_test: END WRACK test'});
			done();
		}, 50);
  })


  // 0x74 NUMEV
  // should be received ok
  // and then should trigger a NERD to be sent, as no event count set for target nodeNumber
  //
  itParam("NUMEV test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN NUMEV test ' + JSON.stringify(value)});
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    var testMessage = cbusLib.encodeNUMEV(value.nodeNumber, 1)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("NUMEV")
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNEVN")
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("NERD")
      winston.info({message: 'unit_test: END NUMEV test'});
			done();
		}, 200);
  })


  function GetTestCase_GRSP() {
    var argA, argB, argC, argD, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = "00"}
        if (b == 2) {argB = "01"}
        if (b == 3) {argB = "FF"}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          for (var d = 1; d<= 3; d++) {
            if (d == 1) {argD = 0}
            if (d == 2) {argD = 1}
            if (d == 3) {argD = 255}
              testCases.push({'nodeNumber':argA, 'opCode': argB, "serviceIndex":argC, "result":argD});
          }
        }
      }
    }
    return testCases;
  }

  // 0xAF GRSP
  //
  itParam("GRSP test ${JSON.stringify(value)}", GetTestCase_GRSP(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN GRSP test '});
    var testMessage = cbusLib.encodeGRSP(value.nodeNumber, value.opCode, value.serviceIndex, value.result)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("GRSP")
      winston.info({message: 'unit_test: END GRSP test'});
			done();
		}, 30);
  })

  // 0xAC SD
  //
  it("SD test", function (done) {
    winston.info({message: 'unit_test: BEGIN SD test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    // nodeNumber, serviceIndex, serviceType, serviceVersion
    var testMessage = cbusLib.encodeSD(1, 2, 3, 4)
    mock_messageRouter.inject(testMessage)

    setTimeout(function(){
      winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn[3])}`});
      expect(nodeTraffic[0].json.mnemonic).to.equal("SD")
      let found = false
      mock_messageRouter.messagesIn.forEach(msg => {
        if (msg.mnemonic == 'RQSD') { 
          found = true
          expect(msg.nodeNumber).to.equal(1)
          expect(msg.ServiceIndex).to.equal(2)
        }
      })
      expect(found).to.equal(true)
/*
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('RQNPN')
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('RQNPN')
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('RQNPN')
      expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal('RQSD')
      expect(mock_messageRouter.messagesIn[3].nodeNumber).to.equal(1)
      expect(mock_messageRouter.messagesIn[3].ServiceIndex).to.equal(2)
*/      
      winston.info({message: 'unit_test: END SD test'});
      done();
    }, 300);
  })


  // 0xB5 NEVAL
  //
  itParam("NEVAL test ${JSON.stringify(value)}", GetTestCase_event_by_index(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN NEVAL test ' + JSON.stringify(value)});
    // ensure event does exist with correct eventIndex
    var eventIdentifier = "00000001"
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber].storedEventsNI = {}
    node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventIdentifier] ={"eventIndex":value.eventIndex, "eventIdentifier":eventIdentifier}

    var testMessage = cbusLib.encodeNEVAL(value.nodeNumber, value.eventIndex, value.eventVariableIndex, value.eventVariableValue)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("NEVAL")
      winston.info({message: 'unit_test: nodeConfig ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber])});
      expect(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventIdentifier].eventIndex).to.equal(value.eventIndex)
      expect(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventIdentifier].variables[value.eventVariableIndex]).to.equal(value.eventVariableValue)
      winston.info({message: 'unit_test: END NEVAL test'});
			done();
		}, 30);
  })


  // 0xB6 PNN
  // PNN should be received ok
  // then should trigger a RQEVN command for that node
  //
  itParam("PNN test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN PNN test '});
    let manufacturerId = 1
    let moduleId = 2
    let flags =3
    var testMessage = cbusLib.encodePNN(value.nodeNumber, manufacturerId, moduleId, flags)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("PNN")
      let nodeConfig = node.nodeConfig.nodes[value.nodeNumber]
      expect(nodeConfig.parameters[1]).to.equal(manufacturerId)
      expect(nodeConfig.parameters[3]).to.equal(moduleId)
      expect(nodeConfig.parameters[8]).to.equal(flags)
      winston.info({message: 'unit_test: END PNN test'});
			done();
		}, 100);
  })


  function GetTestCase_DGN() {
    var argA, argB, argC, argD, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 2; b++) {
        if (b == 1) {argB = 1}      // service index starts at 1
        if (b == 2) {argB = 255}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          for (var d = 1; d<= 3; d++) {
            if (d == 1) {argD = 0}
            if (d == 2) {argD = 1}
            if (d == 3) {argD = 255}
              testCases.push({'nodeNumber':argA, 'ServiceIndex': argB, "DiagnosticCode":argC, "DiagnosticValue":argD});
          }
        }
      }
    }
    return testCases;
  }

  // 0xC7 DGN
  //
  itParam("DGN test ${JSON.stringify(value)}", GetTestCase_DGN(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN DGN test ' + JSON.stringify(value)});
    //     encodeDGN(nodeNumber, ServiceIndex, DiagnosticCode, DiagnosticValue) {
    var testMessage = cbusLib.encodeDGN(value.nodeNumber, value.ServiceIndex, value.DiagnosticCode, value.DiagnosticValue)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    // create entry for service index
    node.nodeConfig.nodes[value.nodeNumber].services[value.ServiceIndex] = {
      "ServiceIndex": value.ServiceIndex,
      "diagnostics": {}
    }
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.debug({message: 'unit_test: nodeConfig ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].services[value.ServiceIndex])});      
      expect(nodeTraffic[0].json.mnemonic).to.equal("DGN")
      expect(node.nodeConfig.nodes[value.nodeNumber].services[value.ServiceIndex].diagnostics[value.DiagnosticCode].DiagnosticValue).to.equal(value.DiagnosticValue)
      winston.info({message: 'unit_test: END DGN test'});
			done();
		}, 30);
  })


  function GetTestCase_event_by_identifier() {
    var argA, argB, argC, argD, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = 0}
        if (b == 2) {argB = 1}
        if (b == 3) {argB = 65535}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          for (var d = 1; d<= 3; d++) {
            if (d == 1) {argD = 0}
            if (d == 2) {argD = 1}
            if (d == 3) {argD = 255}
              testCases.push({'nodeNumber':argA, 'eventNumber': argB, "eventVariableIndex":argC, "eventVariableValue":argD});
          }
        }
      }
    }
    return testCases;
  }


  // 0xD3 EVANS
  // syntax:  encodeEVANS(nodeNumber, eventNumber, eventVariableIndex, eventVariableValue) 
  //
  itParam("EVANS test ${JSON.stringify(value)}", GetTestCase_event_by_identifier(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN EVANS test ' + JSON.stringify(value)});
    var nodeUnderTest = 1
    node.createNodeConfig(nodeUnderTest)    // create node config for node we're testing
    node.nodeConfig.nodes[nodeUnderTest].storedEventsNI = {}

    node.nodeNumberInLearnMode = nodeUnderTest    // tell MMC that nodeUnderTest is in learn mode

    var testMessage = cbusLib.encodeEVANS(value.nodeNumber, value.eventNumber, value.eventVariableIndex, value.eventVariableValue)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    mock_messageRouter.inject(testMessage)
    const eventIdentifier = utils.decToHex(value.nodeNumber, 4) + utils.decToHex(value.eventNumber, 4)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      expect(nodeTraffic[0].json.mnemonic).to.equal("EVANS")
      winston.info({message: 'unit_test: nodeConfig ' + JSON.stringify(node.nodeConfig.nodes[nodeUnderTest])});
      expect(node.nodeConfig.nodes[nodeUnderTest].storedEventsNI[eventIdentifier].eventIndex).to.equal(value.eventIndex)
      expect(node.nodeConfig.nodes[nodeUnderTest].storedEventsNI[eventIdentifier].variables[value.eventVariableIndex]).to.equal(value.eventVariableValue)
      winston.info({message: 'unit_test: END EVANS test'});
			done();
		}, 30);
  })


  // 0xE2 NAME
  //
  itParam("NAME test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN NAME test ' + JSON.stringify(value)});
    var testMessage = cbusLib.encodeNAME("ABCDEFG")
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.rqnnPreviousNodeNumber = value.nodeNumber
    node.once('requestNodeNumber', function (nodeNumber) {
      winston.debug({message: 'unit_test: node.once - requestNodeNumber ' + nodeNumber});
    })
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      winston.info({message: 'unit_test: result ' + JSON.stringify(nodeTraffic[0])});
      for (let i = 0; i < nodeTraffic.length; i++) {
        winston.info({message: 'unit_test: ' + JSON.stringify(nodeTraffic[i])});
      }
      expect(nodeTraffic[0].json.mnemonic).to.equal("NAME")
      expect(node.nodeConfig.setupMode.NAME).to.equal("ABCDEFG")
//      expect(receivedNodeNumber).to.equal(value.nodeNumber)
//      expect(receivedNAME).to.equal("ABCDEFG")
      winston.info({message: 'unit_test: END NAME test'});
			done();
		}, 300);
  })

  // GetTestCase_eventIdentifier

  // 0xF2 ENRSP
  //
  itParam("ENRSP test ${JSON.stringify(value)}", GetTestCase_eventIdentifier(), function (done, value) {
    winston.info({message: 'unit_test: BEGIN ENRSP test ' + JSON.stringify(value)});
    var testMessage = cbusLib.encodeENRSP(value.nodeNumber, value.eventIdentifier, 1)
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber]['ENRSP_request_variables'] = true
    mock_messageRouter.inject(testMessage)
    setTimeout(function(){
      expect(nodeTraffic[0].json.mnemonic).to.equal("ENRSP")
      winston.info({message: 'unit_test: END ENRSP test'});
			done();
		}, 300);
  })

  //****************************************************************************************** */
  //****************************************************************************************** */
  // Internal functions
  //****************************************************************************************** */
  //****************************************************************************************** */
  
    function GetTestCase_FCU_compatibility() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 2; a++) {
      if (a == 1) {arg1 = true, arg2 = 0x10}
      if (a == 2) {arg1 = false, arg2 = 0x11 }
      testCases.push({'FCU_Compatibility':arg1, "expected_ModeNumber":arg2});
    }
    return testCases;
  }

  // clear_FCU_compatibility test
  //
  itParam("set_FCU_compatibility test ${JSON.stringify(value)}", GetTestCase_FCU_compatibility(), async function (done, value) {
    winston.info({message: 'unit_test: BEGIN set_FCU_compatibility test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.connectionDetails = {"FCU_Compatibility": value.FCU_Compatibility}
    node.set_FCU_compatibility()
    setTimeout(function(){
      for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
        winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
      }
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('MODE')
      expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(0)
      expect(mock_messageRouter.messagesIn[0].ModeNumber).to.equal(value.expected_ModeNumber)
      winston.info({message: 'unit_test: END set_FCU_compatibility test'});
      done();
    }, 50);
  })

  // delete_all_events test
  //
  itParam("delete_all_events test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (done, value) {
    winston.info({message: 'unit_test: BEGIN delete_all_events test '});
    mock_messageRouter.messagesIn = []
    await node.delete_all_events(value.nodeNumber)
    setTimeout(function(){
      for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
        winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
      }
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNLRN")
      expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("NNCLR")
      expect(mock_messageRouter.messagesIn[1].nodeNumber).to.equal(value.nodeNumber)
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("NNULN")
      expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(value.nodeNumber)
      winston.info({message: 'unit_test: END delete_all_events test'});
			done();
		}, 100);
  })

  // event_unlearn test
  //
  it("event_unlearn test", function (done) {
    winston.info({message: 'unit_test: BEGIN event_unlearn test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    let nodeNumber = 1
    let eventIdentifier = '00000001'
    node.event_unlearn(nodeNumber, eventIdentifier)
    setTimeout(function(){
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NNLRN')
      expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('EVULN')
      expect(mock_messageRouter.messagesIn[1].eventIdentifier).to.equal(eventIdentifier)
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('NNULN')
      expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(nodeNumber)
      winston.info({message: 'unit_test: END event_unlearn test'});
      done();
    }, 200);
  })

  // Read_EV_in_learn_mode test
  //
  it("Read_EV_in_learn_mode test", function (done) {
    winston.info({message: 'unit_test: BEGIN Read_EV_in_learn_mode test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    let nodeNumber = 1
    let eventIdentifier = '00000002'
    let eventVariableIndex = 3
    node.Read_EV_in_learn_mode(nodeNumber, eventIdentifier, eventVariableIndex)
    setTimeout(function(){
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NNLRN')
      expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('REQEV')
      expect(mock_messageRouter.messagesIn[1].eventIdentifier).to.equal(eventIdentifier)
      expect(mock_messageRouter.messagesIn[1].eventVariableIndex).to.equal(eventVariableIndex)
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('NNULN')
      expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(nodeNumber)
      winston.info({message: 'unit_test: END Read_EV_in_learn_mode test'});
      done();
    }, 50);
  })

  //
  // Test to check requesting EV's by identfifier, for CBUS, not VLCB
  // initial REVAL should return number of subsequent EV's which should then be requested
  // so check the number of REVAL's is correct - should be 3 in total
  //
  itParam("requestAllEventVariablesByIdentifier test ${JSON.stringify(value)}", GetTestCase_events_with_identifier(), async function (value) {
    winston.info({message: 'unit_test: BEGIN requestAllEventVariablesByIdentifier test ' + JSON.stringify(value)});
    // ensure event does exist with correct eventIndex
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber].parameters[5] = 2
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, value.eventIndex)
    winston.info({message: 'unit_test: storedEventsNI ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI, null, " ")});
    winston.info({message: 'unit_test: eventsByIndex ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].eventsByIndex, null, " ")});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    await node.requestAllEventVariablesByIdentifier(value.nodeNumber, value.eventIdentifier)

    const timeout = Date.now() + 2000
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < 4) && Date.now() < timeout) {
      await utils.sleep(1)
    }

    for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
      winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NERD')
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn.length).to.equal(4)
    winston.info({message: 'unit_test: END requestAllEventVariablesByIdentifier test '});
  })

  //
  // Test to check requesting EV's by identfifier, for VLCB
  // initial REQEV should return number of subsequent EV's
  // so check the number of REVAL's is correct - should be 3 in total
  //
  itParam("requestAllEventVariablesByIdentifier_VLCB test ${JSON.stringify(value)}", GetTestCase_events_with_identifier(), async function (value) {
    winston.info({message: 'unit_test: BEGIN requestAllEventVariablesByIdentifier_VLCB test ' + JSON.stringify(value)});
    // ensure event does exist with correct eventIndex
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber].VLCB = true
    node.nodeConfig.nodes[value.nodeNumber].parameters[5] = 2
    node.nodeConfig.nodes[value.nodeNumber].storedEventsNI = {}
    node.nodeConfig.nodes[value.nodeNumber].eventsByIndex = {}
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, value.eventIndex)
    winston.info({message: 'unit_test: storedEventsNI ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI, null, " ")});
    winston.info({message: 'unit_test: eventsByIndex ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].eventsByIndex, null, " ")});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    await node.requestAllEventVariablesByIdentifier(value.nodeNumber, value.eventIdentifier)

    const timeout = Date.now() + 2000
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < 9) && Date.now() < timeout) {
      await utils.sleep(1)
    }

    for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
      winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NNLRN')
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('REQEV')
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('NNULN')
    expect(mock_messageRouter.messagesIn.length).to.equal(9)
    winston.info({message: 'unit_test: END requestAllEventVariablesByIdentifier_VLCB test '});
  })

  //
  // Test to check requesting EV's by index
  // initial REVAL should return number of subsequent EV's which should then be requested
  // so check the number of REVAL's is correct - should be 3 in total
  // response to REVAL - NEVAL is tested elsewhere
  //
  itParam("requestAllEventVariablesByIndex test ${JSON.stringify(value)}", GetTestCase_events_with_identifier(), async function (value) {
    winston.info({message: 'unit_test: BEGIN requestAllEventVariablesByIndex test ' + JSON.stringify(value)});
    // ensure event does exist with correct eventIndex
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber].parameters[5] = 2
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, value.eventIndex)
    winston.info({message: 'unit_test: storedEventsNI ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI, null, " ")});
    winston.info({message: 'unit_test: eventsByIndex ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber].eventsByIndex, null, " ")});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    await node.requestAllEventVariablesByIndex(value.nodeNumber, value.eventIndex)

    const timeout = Date.now() + 2000
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < 3) && Date.now() < timeout) {
      await utils.sleep(1)
    }

    for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
      winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('REVAL')
    expect(mock_messageRouter.messagesIn.length).to.equal(3)
    winston.info({message: 'unit_test: END requestAllEventVariablesByIndex test '});
  })

  // request_all_node_variables
  //
  it("request_all_node_variables test ", async function () {
    winston.info({message: 'unit_test: BEGIN request_all_node_variables test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    let nodeNumber = 1
    node.createNodeConfig(1)    // create node config for node we're testing
    node.nodeConfig.nodes[nodeNumber].parameters[6] = 2
    await node.request_all_node_variables(nodeNumber)
    await waitForCBUSMessages(2)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NVRD')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[0].nodeVariableIndex).to.equal(1)
    winston.info({message: 'unit_test: END request_all_node_variables test'});
  })


  // request_all_node_variables_vlcb
  //
  it("request_all_node_variables_vlcb test ", async function () {
    winston.info({message: 'unit_test: BEGIN request_all_node_variables_vlcb test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    let nodeNumber = 1
    node.createNodeConfig(1)    // create node config for node we're testing
    node.nodeConfig.nodes[nodeNumber].parameters[6] = 2
    node.nodeConfig.nodes[nodeNumber].VLCB = true
    await node.request_all_node_variables(nodeNumber)
    await waitForCBUSMessages(3)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NVRD')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[0].nodeVariableIndex).to.equal(0)
    expect(mock_messageRouter.messagesIn[1].nodeVariableIndex).to.equal(1)
    expect(mock_messageRouter.messagesIn[2].nodeVariableIndex).to.equal(2)
    winston.info({message: 'unit_test: END request_all_node_variables_vlcb test'});
  })





  function GetTestCase_event_by_index() {
    var argA, argB, argC, argD, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = 0}
        if (b == 2) {argB = 1}
        if (b == 3) {argB = 255}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          for (var d = 1; d<= 3; d++) {
            if (d == 1) {argD = 0}
            if (d == 2) {argD = 1}
            if (d == 3) {argD = 255}
              testCases.push({'nodeNumber':argA, 'eventIndex': argB, "eventVariableIndex":argC, "eventVariableValue":argD});
          }
        }
      }
    }
    return testCases;
  }


  // Function used when NEVAL is returned
  // NEVAL uses eventIndex, not eventIdentifier
  // So event must already exist in storedEventsNI, so it can find it
  //
  itParam("storeEventVariableByIndex test ${JSON.stringify(value)}", GetTestCase_event_by_index(), async function (value) {
    winston.info({message: 'unit_test: BEGIN storeEventVariableByIndex test ' + JSON.stringify(value)});
    // ensure event does exist with correct eventIndex
    var eventidentifier = "00000001"
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.nodes[value.nodeNumber].storedEventsNI = {}
    node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventidentifier] ={"eventIndex":value.eventIndex, "eventIdentifier":eventidentifier}
  
    node.storeEventVariableByIndex(value.nodeNumber, value.eventIndex, value.eventVariableIndex, value.eventVariableValue)
    winston.info({message: 'unit_test: nodeConfig ' + JSON.stringify(node.nodeConfig.nodes[value.nodeNumber])});
    expect(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventidentifier].eventIndex).to.equal(value.eventIndex)
    expect(node.nodeConfig.nodes[value.nodeNumber].storedEventsNI[eventidentifier].variables[value.eventVariableIndex]).to.equal(value.eventVariableValue)
    winston.info({message: 'unit_test: END storeEventVariableByIndex test '});
  })


  function GetTestCase_events_with_identifier() {
    var argA, argB, argC, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = '00000000'}
        if (b == 2) {argB = '00000001'}
        if (b == 3) {argB = 'FFFFFFFF'}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          testCases.push({'nodeNumber':argA, 'eventIdentifier': argB, "eventIndex":argC});
        }
      }
    }
    return testCases;
  }
  
  // postOpcodeProcessing
  // use a new node number
  // and a message that isn't PNN
  //
  it("postOpcodeProcessing test", async function () {
    winston.info({message: 'unit_test: BEGIN postOpcodeProcessing test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    node.nodeDescripter_Queue = []
    node.inUnitTest = false       // just for this test
    let nodeNumber = 3
    node.createNodeConfig(nodeNumber, false)
    // round trip to get json decode
    let cbusmsg = cbusLib.decode(cbusLib.encodeWRACK(nodeNumber))
    await node.postOpcodeProcessing(cbusmsg)

    const timeout = Date.now() + 2000
    while ((node.CBUS_Queue.length > 0 || mock_messageRouter.messagesIn.length < 8) && Date.now() < timeout) {
      await utils.sleep(1)
    }

    winston.info({message: `unit_test: result ${JSON.stringify(mock_messageRouter.messagesIn)}`});
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[0].parameterIndex).to.equal(8)
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[1].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[1].parameterIndex).to.equal(1)
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[2].parameterIndex).to.equal(3)
    expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[3].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[3].parameterIndex).to.equal(7)
    expect(mock_messageRouter.messagesIn[4].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[4].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[4].parameterIndex).to.equal(2)
    expect(mock_messageRouter.messagesIn[5].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[5].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[5].parameterIndex).to.equal(9)
    expect(mock_messageRouter.messagesIn[6].mnemonic).to.equal('RQNPN')
    expect(mock_messageRouter.messagesIn[6].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[6].parameterIndex).to.equal(20)
    expect(mock_messageRouter.messagesIn[7].mnemonic).to.equal('RQEVN')
    expect(mock_messageRouter.messagesIn[7].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn.length).to.equal(8)
    winston.info({message: 'unit_test: END postOpcodeProcessing test'});
  })


  // update_node_variable_in_learnMode test
  //
  it("update_node_variable_in_learnMode test", async function () {
    winston.info({message: 'unit_test: BEGIN update_node_variable_in_learnMode test '});
    mock_messageRouter.messagesIn = []
    nodeTraffic = []
    let nodeNumber = 1
    let nodeVariableIndex = 2
    let nodeVariableValue = 3
    node.update_node_variable_in_learnMode(nodeNumber, nodeVariableIndex, nodeVariableValue)
    await waitForCBUSMessages(3)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal('NNLRN')
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal('NVSET')
    expect(mock_messageRouter.messagesIn[1].nodeVariableIndex).to.equal(nodeVariableIndex)
    expect(mock_messageRouter.messagesIn[1].nodeVariableValue).to.equal(nodeVariableValue)
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal('NNULN')
    expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(nodeNumber)
    winston.info({message: 'unit_test: END update_node_variable_in_learnMode test'});
  })



  //****************************************************************************************** */
  //****************************************************************************************** */
  // functions called by socket server
  //****************************************************************************************** */
  //****************************************************************************************** */

  function GetTestCase_teach_event() {
    var argA, argB, argC, argD, argE, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = "00000000", argE = 1}
        if (b == 2) {argB = "00000001", argE = 2}
        if (b == 3) {argB = "FFFFFFFF", argE = 3}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
          for (var d = 1; d<= 3; d++) {
            if (d == 1) {argD = 0}
            if (d == 2) {argD = 1}
            if (d == 3) {argD = 255}
              testCases.push({'nodeNumber':argA, 'eventIdentifier': argB, 'eventIndex':argE, "eventVariableIndex":argC, "eventVariableValue":argD});
          }
        }
      }
    }
    return testCases;
  }

  function GetTestCase_event_read() {
    var argA, argB, argC, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = "00000000"}
        if (b == 2) {argB = "00000001"}
        if (b == 3) {argB = "FFFFFFFF"}
        for (var c = 1; c<= 3; c++) {
          if (c == 1) {argC = 0}
          if (c == 2) {argC = 1}
          if (c == 3) {argC = 255}
            testCases.push({'nodeNumber':argA, 'eventIdentifier': argB, "eventVariableIndex":argC});
        }
      }
    }
    return testCases;
  }


  //
  //
  //
  itParam("event_teach_by_identifier test ${JSON.stringify(value)}", GetTestCase_teach_event(), async function (value) {
    winston.info({message: 'unit_test: BEGIN event_teach_by_identifier test '});
    mock_messageRouter.messagesIn = []
    // create node config for node we're testing
    node.createNodeConfig(value.nodeNumber)
    // ensure event does exist, so shouldn't refresh events, but will just refresh variable
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, value.eventIndex)
    //
    await node.event_teach_by_identifier(value.nodeNumber, value.eventIdentifier, value.eventVariableIndex, value.eventVariableValue)
    await waitForCBUSMessages(4)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNLRN")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("EVLRN")
    expect(mock_messageRouter.messagesIn[1].eventVariableIndex).to.equal(value.eventVariableIndex)
    expect(mock_messageRouter.messagesIn[1].eventVariableValue).to.equal(value.eventVariableValue)
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("NNULN")
    expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal("REVAL")
    expect(mock_messageRouter.messagesIn.length).to.equal(4)
    winston.info({message: 'unit_test: END event_teach_by_identifier test'});
  })


  //
  //
  //
  it("new_event_teach_2_by_identifier test", async function () {
    winston.info({message: 'unit_test: BEGIN new_event_teach_2_by_identifier test'});
    mock_messageRouter.messagesIn = []
    // ensure event doesn't exist, so should always refresh all events
    node.createNodeConfig(1)
    //
    await node.event_teach_by_identifier(1, "12345678", 1, 0)
    await waitForMinimumCBUSMessages(4)
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNLRN")
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("EVLRN")
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("NNULN")
      expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal("RQEVN")
    winston.info({message: 'unit_test: END new_event_teach_2_by_identifier test'});
  })


  //
  //
  //
  itParam("event_teach_by_index test ${JSON.stringify(value)}", GetTestCase_teach_event(), async function (value) {
    winston.info({message: `unit_test: BEGIN event_teach_by_index test ${JSON.stringify(value)}`});
    mock_messageRouter.messagesIn = []
    // create node config for node we're testing
    node.createNodeConfig(value.nodeNumber)
    // ensure event does exist, so shouldn't refresh events, but will just refresh variable
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, value.eventIndex)
    //
    await node.event_teach_by_index(value.nodeNumber, value.eventIdentifier, value.eventIndex, value.eventVariableIndex, value.eventVariableValue)
    await waitForCBUSMessages(4)
      expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNLRN")
      expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
      expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("EVLRNI")
      expect(mock_messageRouter.messagesIn[1].eventidentifier).to.equal(value.eventidentifier)
      expect(mock_messageRouter.messagesIn[1].eventindex).to.equal(value.eventindex)
      expect(mock_messageRouter.messagesIn[1].eventVariableIndex).to.equal(value.eventVariableIndex)
      expect(mock_messageRouter.messagesIn[1].eventVariableValue).to.equal(value.eventVariableValue)
      expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("NNULN")
      expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(value.nodeNumber)
      expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal("REVAL")
      expect(mock_messageRouter.messagesIn.length).to.equal(4)
    winston.info({message: 'unit_test: END event_teach_by_index test'});
  })


  //
  //
  //
  itParam("requestEventVariableByIdentifier test ${JSON.stringify(value)}", GetTestCase_event_read(), async function (value) {
    winston.info({message: 'unit_test: BEGIN requestEventVariableByIdentifier test: ' + JSON.stringify(value) });
    
    mock_messageRouter.messagesIn = []
    node.nodeConfig.nodes = {}          // start with clean slate
    /*
    var data = {"nodeNumber": value.nodeNumber,
      "eventName": value.eventIdentifier,
      "eventIndex": 1,
      "eventVariableId": value.eventVariableIndex,
      "eventVariableValue": 255
    }
      */
    node.updateEventInNodeConfig(value.nodeNumber, value.eventIdentifier, 1)
    await node.requestEventVariableByIdentifier(value.nodeNumber, value.eventIdentifier, value.eventVariableIndex) 
  
    await waitForCBUSMessages(1)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("REVAL")
    winston.info({message: 'unit_test: END requestEventVariableByIdentifier test'});

  })

  function GetTestCase_nodeFlags() {
    var arg1, arg2, arg3, arg4, testCases = [];
    for (var a = 1; a<= 3; a++) {
      // first test, legacy CBUS, expect one by one REVAL/NEVAL, preceeded by NERD
      if (a == 1) {arg1 = 1, arg2=false, arg3 = true, arg4 = 14} // vlcb = false, FCU_Compatability = true
      // 2nd test, VLCB, but one by one REQEV/EVANS
      if (a == 2) {arg1 = 1, arg2=true, arg3 = true, arg4 = 10} // vlcb = true, FCU_Compatability = true - one NNLRN/NNULN pair for the whole walk
      // 3rd test
      if (a == 3) {arg1 = 1, arg2=true, arg3 = false, arg4 = 12} // vlcb = true, FCU_Compatability = false - one NNLRN/NNULN pair for the whole walk
      testCases.push({'nodeNumber':arg1, 'VLCB':arg2, "FCU_Compatability":arg3, "count":arg4});
    }
    return testCases;
  }

  //
  //
  //
  itParam("requestAllEventVariablesForNode test ${JSON.stringify(value)}", GetTestCase_nodeFlags(), async function (value) {
    winston.info({message: `unit_test: BEGIN requestAllEventVariablesForNode test: ${JSON.stringify(value)}` });   
    mock_messageRouter.messagesIn = []
    nodeTraffic=[]
    mock_messageRouter.FCU_Compatability = value.FCU_Compatability
    node.updateEventInNodeConfig(value.nodeNumber, "00001111", 1)
    node.updateEventInNodeConfig(value.nodeNumber, "00002222", 2)
    node.nodeConfig.nodes[value.nodeNumber].parameters[5] = 2       // two events
    node.nodeConfig.nodes[value.nodeNumber].VLCB = value.VLCB
    await node.requestAllEventVariablesForNode(value.nodeNumber)

    const timeout = Date.now() + 2000
    while ((node.CBUS_Queue.length > 0 || nodeTraffic.length < value.count) && Date.now() < timeout) {
      await utils.sleep(1)
    }

    for (let i = 0; i < nodeTraffic.length; i++) {
      winston.info({message: `unit_test: nodeTraffic  ${nodeTraffic[i].direction} ${nodeTraffic[i].json.encoded} ${nodeTraffic[i].json.text}`});
    }
    expect(node.CBUS_Queue.length).to.equal(0)
    expect(nodeTraffic.length).to.equal(value.count)
    winston.info({message: 'unit_test: END requestAllEventVariablesForNode test'});
  })

  // request_all_node_events test
  //
  itParam("request_all_node_events test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN request_all_node_events test: ' + JSON.stringify(value) });
    
    mock_messageRouter.messagesIn = []

    await node.request_all_node_events(value.nodeNumber)
    await waitForCBUSMessages(1)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("RQEVN")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    winston.info({message: 'unit_test: END request_all_node_events test'});

  })

  // request_all_node_events_by_index test
  //
  itParam("request_all_node_events_by_index test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN request_all_node_events_by_index test: ' + JSON.stringify(value) });
    
    mock_messageRouter.messagesIn = []

    await node.request_all_node_events_by_index(value.nodeNumber, 2)
    await waitForCBUSMessages(3)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NENRD")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("NENRD")
    expect(mock_messageRouter.messagesIn[1].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("RQEVN")
    expect(mock_messageRouter.messagesIn[2].nodeNumber).to.equal(value.nodeNumber)
    winston.info({message: 'unit_test: END request_all_node_events_by_index test'});

  })

  // request_node_event_by_index test
  //
  itParam("request_node_event_by_index test ${JSON.stringify(value)}", GetTestCase_eventIndex(), async function (value) {
    winston.info({message: 'unit_test: BEGIN request_node_event_by_index test: '});
    
    mock_messageRouter.messagesIn = []

    await node.request_node_event_by_index(value.nodeNumber, value.eventIndex)
    await waitForCBUSMessages(1)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NENRD")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[0].eventIndex).to.equal(value.eventIndex)
    winston.info({message: 'unit_test: END request_node_event_by_index test'});

  })

  // request_all_node_parameters test
  //
  it("request_all_node_parameters test", async function () {
    winston.info({message: 'unit_test: BEGIN request_all_node_parameters test: '});
    mock_messageRouter.messagesIn = []
    let nodeNumber = 1
    await node.request_all_node_parameters(nodeNumber)
    await waitForCBUSMessages(1)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("RQNPN")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[0].parameterIndex).to.equal(0)
    winston.info({message: 'unit_test: END request_all_node_parameters test'});
  })


  //
  //
  //
  itParam("eventSend test ${JSON.stringify(value)}", GetTestCase_events_with_type(), function (value) {
    winston.info({message: 'unit_test: BEGIN eventSend test '});
    node.nodeConfig.events = []
    var busIdentifier = utils.decToHex(value.nodeNumber, 4) + utils.decToHex(value.eventNumber, 4)
    if (value.type == 'long'){
      busIdentifier = 'L' + busIdentifier
    } else {
      busIdentifier = 'S' + busIdentifier
    }
    node.eventSend(value.nodeNumber, value.eventNumber, 'on', value.type)
    winston.info({message: 'unit_test: node.nodeConfig.events ' + JSON.stringify(node.nodeConfig.events[busIdentifier])});
    expect(node.nodeConfig.events[busIdentifier].nodeNumber).to.equal(value.nodeNumber)
    expect(node.nodeConfig.events[busIdentifier].eventNumber).to.equal(value.eventNumber)
    winston.info({message: 'unit_test: END eventSend test'});
  })


  //
  // This test focuses just on bus events
  // should remove both long and short events just for the target node
  //
  itParam("removeNodeBusEvents test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), function (value) {
    winston.info({message: 'unit_test: BEGIN removeNodeBusEvents test '});
    node.createNodeConfig(value.nodeNumber)    // create node config for node we're testing
    node.nodeConfig.events = []
    // use eventSend to create busEvents...
    node.eventSend(value.nodeNumber, 1, 'on', 'short')      // expect to be deleted
    node.eventSend(value.nodeNumber, 65535, 'on', 'short')  // expect to be deleted
    node.eventSend(value.nodeNumber, 1, 'on', 'long')       // expect to be deleted
    node.eventSend(value.nodeNumber, 65535, 'on', 'long')   // expect to be deleted
    node.eventSend(55, 1, 'on', 'short')                    // expect to remain
    node.eventSend(55, 1, 'on', 'long')                     // expect to remain
    expect (Object.keys(node.nodeConfig.events).length).to.equal(6)   // check all pressent
    node.removeNodeEvents(value.nodeNumber)
    for (const key of Object.keys(node.nodeConfig.events)) {
      winston.info({message: 'unit_test: Event ' + key});
    }
    expect (Object.keys(node.nodeConfig.events).length).to.equal(2)   // check expected number remaining
    winston.info({message: 'unit_test: END removeNodeBusEvents test'});
  })


  //
  //
  //
  itParam("request_node_variable test ${JSON.stringify(value)}", GetTestCase_nodeNumber(), async function (value) {
    winston.info({message: 'unit_test: BEGIN request_node_variable test: ' + JSON.stringify(value) });
    mock_messageRouter.messagesIn = []
    await node.request_node_variable(value.nodeNumber, 2)
    await waitForCBUSMessages(1)
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NVRD")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(value.nodeNumber)
    expect(mock_messageRouter.messagesIn[0].nodeVariableIndex).to.equal(2)
    winston.info({message: 'unit_test: END request_node_variable test'});

  })

  function GetTestCase_getTimeGap() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 7; a++) {
      if (a == 1) {arg1 = cbusLib.decode(cbusLib.encodeNERD(1)), arg2=300}
      if (a == 2) {arg1 = cbusLib.decode(cbusLib.encodeNVRD(1, 0)), arg2=300}
      if (a == 3) {arg1 = cbusLib.decode(cbusLib.encodeQNN()), arg2=400}
      if (a == 4) {arg1 = cbusLib.decode(cbusLib.encodeREVAL(1, 1, 0)), arg2=300}
      if (a == 5) {arg1 = cbusLib.decode(cbusLib.encodeREQEV(1, 1, 0)), arg2=300}
      if (a == 6) {arg1 = cbusLib.decode(cbusLib.encodeRQNPN(1, 0)), arg2=300}
      if (a == 7) {arg1 = cbusLib.decode(cbusLib.encodeWRACK(1)), arg2=40}
      testCases.push({'cbusMsg':arg1, 'timeGap': arg2});
    }
    return testCases;
  }

  //
  // For this test, we don't want the unit test override in getTimeGap
  //
  itParam("getTimeGap test ${JSON.stringify(value)}", GetTestCase_getTimeGap(), async function (value) {
    winston.info({message: 'unit_test: BEGIN getTimeGap test: ' + JSON.stringify(value) });
    node.inUnitTest = false
    node.LastCbusMessage = value.cbusMsg
    let result = node.getTimeGap() 
    winston.info({message: `unit_test: getTimeGap test: result ${result}`});
    expect(result).to.equal(value.timeGap)
    node.inUnitTest = true
    winston.info({message: 'unit_test: END getTimeGap test'});
  })

  //
  it("remove_node test ", function () {
    winston.info({message: 'unit_test: BEGIN remove_node test '});
    node.nodeConfig.nodes={}
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    let nodeNumber = 99
    node. createNodeConfig(nodeNumber, false)
    winston.info({message: `unit_test: nodes ${JSON.stringify(node.nodeConfig.nodes)}`});
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    expect(Object.keys(node.nodeConfig.nodes).length).to.equal(1)
    node.remove_node(nodeNumber)
    winston.info({message: `unit_test: nodes ${JSON.stringify(node.nodeConfig.nodes)}`});
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    expect(Object.keys(node.nodeConfig.nodes).length).to.equal(0)
    winston.info({message: 'unit_test: END remove_node test '});
  })


  //
  it("remove_multiple_nodes test ", function () {
    winston.info({message: 'unit_test: BEGIN remove_multiple_nodes test '});
    node.nodeConfig.nodes={}
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    node. createNodeConfig(1, false)
    node. createNodeConfig(2, false)
    node. createNodeConfig(3, false)
    winston.info({message: `unit_test: nodes ${JSON.stringify(node.nodeConfig.nodes, null, " ")}`});
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    expect(Object.keys(node.nodeConfig.nodes).length).to.equal(3)
    node.remove_multiple_nodes([1, 2])
    winston.info({message: `unit_test: nodes ${JSON.stringify(node.nodeConfig.nodes, null, " ")}`});
    winston.info({message: `unit_test: nodes ${Object.keys(node.nodeConfig.nodes).length}`});
    expect(Object.keys(node.nodeConfig.nodes).length).to.equal(1)
    winston.info({message: 'unit_test: END remove_multiple_nodes test '});
  })

  // reset_node test
  //
  it("reset_node test", async function () {
    winston.info({message: 'unit_test: BEGIN reset_node test: '});
    mock_messageRouter.messagesIn = []
    let nodeNumber = 1
    node.reset_node(nodeNumber)
    //await waitForCBUSMessages(3)
    await waitForCBUSMessages(4)    // [KeithB 2026-12-07] + RQNPN 0 to re-read all parameters after the reset

    for (let i = 0; i < mock_messageRouter.messagesIn.length; i++) {
      winston.info({message: 'unit_test: messagesIn ' + JSON.stringify(mock_messageRouter.messagesIn[i])});
    }
    expect(mock_messageRouter.messagesIn[0].mnemonic).to.equal("NNRST")
    expect(mock_messageRouter.messagesIn[0].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[1].mnemonic).to.equal("RQNPN")
    expect(mock_messageRouter.messagesIn[1].nodeNumber).to.equal(nodeNumber)
    expect(mock_messageRouter.messagesIn[2].mnemonic).to.equal("MODE")
    expect(mock_messageRouter.messagesIn[3].mnemonic).to.equal("RQNPN")     // [KeithB 2026-12-07]
    expect(mock_messageRouter.messagesIn[3].parameterIndex).to.equal(0)
    winston.info({message: 'unit_test: END reset_node test'});
  })



    function GetTestCase_MDF() {
    var arg1, arg2, arg3, arg4, arg5, testCases = [];
    for (var a = 1; a<= 7; a++) {
      // complete match
      if (a == 1) {arg1 = "YYYY", arg2 = "1a", arg3 = "11", arg4 = "MDFTEST-YYYY-1a--P11.json", arg5 = "USER"}
      // filename, no processorType
      if (a == 2) {arg1 = "YYYY", arg2 = "1b", arg3 = "", arg4 = "MDFTEST-YYYY-1b.json", arg5 = "USER"}
      // filename, no processorType - version case wrong
      if (a == 3) {arg1 = "YYYY", arg2 = "1B", arg3 = "13", arg4 = "MDFTEST-YYYY-1b.json", arg5 = "USER"}
      // processor type lower case processor
      if (a == 4) {arg1 = "YYYY", arg2 = "1c", arg3 = "11", arg4 = "MDFTEST-YYYY-1c--p11.json", arg5 = "USER"}
      // processor type lower case p - version case wrong
      if (a == 4) {arg1 = "YYYY", arg2 = "1C", arg3 = "11", arg4 = "MDFTEST-YYYY-1c--p11.json", arg5 = "USER"}
      // processor type lower case p - version case wrong, system only
      if (a == 5) {arg1 = "YYYY", arg2 = "2A", arg3 = "11", arg4 = "MDFTEST-YYYY-2a--p11.json", arg5 = "SYSTEM"}
      // wrong processor type, system only
      if (a == 6) {arg1 = "YYYY", arg2 = "2a", arg3 = "31", arg4 = "MDFTEST-YYYY-2a.json", arg5 = "SYSTEM"}
      // no file found
      if (a == 7) {arg1 = "YYYY", arg2 = "9u", arg3 = "13", arg4 = undefined}
      testCases.push({'moduleIdentifier':arg1, 'version':arg2, 'processorType':arg3, 'result':arg4, "location":arg5});
    }
    return testCases;
  }


  //
  //
  //
  itParam("getNodeDescriptor test ${JSON.stringify(value)}", GetTestCase_MDF(), async function (value) {
    winston.info({message: 'unit_test: BEGIN getNodeDescriptor test: ' + JSON.stringify(value) });
    node.nodeConfig.nodes={}
    node.createNodeConfig(1)
    node.nodeConfig.nodes[1].moduleIdentifier = value.moduleIdentifier
    node.nodeConfig.nodes[1].moduleVersion = value.version
    node.nodeConfig.nodes[1].firmwareProcessorType = value.processorType
    const result = node.getNodeDescriptor(1);
    winston.info({message: 'result: ' + JSON.stringify(result)})
    if (value.result != undefined){
      expect(result.moduleDescriptorFilename).to.equal(value.result)
      expect(result.moduleDescriptorLocation).to.equal(value.location)
    } else {
      // not expecting a result for this test
      expect(result.moduleDescriptorFilename).to.equal(undefined)
    }
    winston.info({message: 'unit_test: END getNodeDescriptor test'});

  })




})
