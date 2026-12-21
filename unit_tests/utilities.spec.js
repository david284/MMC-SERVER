const winston = require('./config/winston_test.js')
winston.info({message: 'FILE: utilities.spec.js'});
const expect = require('chai').expect;
const itParam = require('mocha-param');

// Scope:
// variables declared outside of the class are 'global' to this module only
// callbacks need a bind(this) option to allow access to the class members
// let has block scope (or global if top level)
// var has function scope (or global if top level)
// const has block scope (like let), but can't be changed through reassigment or redeclared

const utils = require('../VLCB-server/utilities.js')

describe('utilities tests', function(){


	before(function(done) {
		winston.info({message: ' '});
		winston.info({message: '================================================================================'});
    //                      12345678901234567890123456789012345678900987654321098765432109876543210987654321
		winston.info({message: '------------------------------- utilities tests --------------------------------'});
		winston.info({message: '================================================================================'});
		winston.info({message: ' '});
    //
		done();
	});

	beforeEach(function() {
    winston.info({message: ' '});   // blank line to separate tests
    winston.info({message: ' '});   // blank line to separate tests
        // ensure expected CAN header is reset before each test run
	});

	after(function(done) {
 		winston.info({message: ' '});   // blank line to separate tests
    // bit of timing to ensure all winston messages get sent before closing tests completely
    setTimeout(function(){
      done();
    }, 100);
	});																										


  //****************************************************************************************** */
  //
  // Actual tests after here...
  //
  //****************************************************************************************** */  


  function GetTestCase_CANID() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 6; a++) {
      if (a == 1) {arg1 = ":S0000N;", arg2 = 0}
      if (a == 2) {arg1 = ":S0020N;", arg2 = 1}
      if (a == 3) {arg1 = ":S07E0N;", arg2 = 63}
      if (a == 4) {arg1 = ":S0FE0N;", arg2 = 127}
      if (a == 5) {arg1 = ":S0FF0N;", arg2 = 127}
      if (a == 6) {arg1 = ":SFFFFN;", arg2 = 127}
      testCases.push({'MGC':arg1, 'expectedResult': arg2});
    }
    return testCases;
  }

  //
  itParam("getMGCCANID test ${JSON.stringify(value)}", GetTestCase_CANID(), function (value) {
    winston.info({message: 'unit_test: BEGIN getMGCCANID test ' + JSON.stringify(value)})
    const result = utils.getMGCCANID(value.MGC)
    winston.info({message: 'result: ' + JSON.stringify(result)})
    expect(result).to.equal(value.expectedResult);
    winston.info({message: 'unit_test: END getMGCCANID test'})
  })

  it("sleep test ", async function () {
    winston.info({message: 'unit_test: BEGIN sleep test '});
    await utils.sleep(1000)
    winston.info({message: 'unit_test: END sleep test'});
  })


  function GetTestCase_getEventTableIndexNI() {
    var argA, argB, argC, testCases = [];
    for (var a = 1; a<= 3; a++) {
      if (a == 1) {argA = 0}
      if (a == 2) {argA = 1}
      if (a == 3) {argA = 65535}
      for (var b = 1; b<= 3; b++) {
        if (b == 1) {argB = "00000000"}
        if (b == 2) {argB = "00000001"}
        if (b == 3) {argB = "FFFFFFFF"}
        for (var c = 1; c<= 2; c++) {
          if (c == 1) {argC = 1}
          if (c == 2) {argC = undefined}
            testCases.push({'nodeNumber':argA, 'eventIdentifier': argB, "result":argC});
        }
      }
    }
    return testCases;
  }

  itParam("getEventTableIndexNI test ${JSON.stringify(value)}", GetTestCase_getEventTableIndexNI(), function (value) {
    winston.info({message: 'unit_test: BEGIN getEventTableIndexNI test '});
    // create node with no matching events
    var node = {storedEventsNI:{}}
    if (value.result == 1){
      // event should exist, so populate it
      node.storedEventsNI[value.eventIdentifier] = {eventIndex: 1}
    }
    const result = utils.getEventTableIndexNI(node, value.eventIdentifier )
    expect(result).to.equal(value.result)
    winston.info({message: 'unit_test: END getEventTableIndexNI test'});
  })


  function GetTestCase_nodeNumberIsSource() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 4; a++) {
      if (a == 1) {arg1 = "0", arg2 = false}
      if (a == 2) {arg1 = "50", arg2 = true}    // first in expected opCodes
      if (a == 3) {arg1 = "FE", arg2 = true}    // last in expected opCodes
      if (a == 4) {arg1 = "FF", arg2 = false}
      testCases.push({'opCode':arg1, 'expectedResult': arg2});
    }
    return testCases;
  }


  itParam("nodeNumberIsSource test ${JSON.stringify(value)}", GetTestCase_nodeNumberIsSource(), function (value) {
    winston.info({message: 'unit_test: BEGIN nodeNumberIsSource test '});
    const result = utils.nodeNumberIsSource(value.opCode )
    expect(result).to.equal(value.expectedResult)
    winston.info({message: 'unit_test: END nodeNumberIsSource test'});
  })


  function GetTestCase_getModuleVersion() {
    var arg1, arg2, testCases = [];
    for (var a = 1; a<= 8; a++) {
      if (a == 1) {arg1 = { "parameters":{"7":1, "2":0} }, arg2 = "1(0)"}
      if (a == 2) {arg1 = { "parameters":{"7":1, "2":31} }, arg2 = "1(31)"}
      if (a == 3) {arg1 = { "parameters":{"7":1, "2":"@".charCodeAt(0)} }, arg2 = "1(64)"}
      if (a == 4) {arg1 = { "parameters":{"7":1, "2":"a".charCodeAt(0)} }, arg2 = "1a"}
      if (a == 5) {arg1 = { "parameters":{"7":1, "2":"z".charCodeAt(0)} }, arg2 = "1z"}
      if (a == 6) {arg1 = { "parameters":{"7":1, "2":"A".charCodeAt(0)} }, arg2 = "1A"}
      if (a == 7) {arg1 = { "parameters":{"7":1, "2":"Z".charCodeAt(0)} }, arg2 = "1Z"}
      if (a == 8) {arg1 = { "parameters":{"7":1, "2":"~".charCodeAt(0)} }, arg2 = "1(126)"}
      testCases.push({'node':arg1, 'expectedResult': arg2});
    }
    return testCases;
  }

  itParam("getModuleVersion test ${JSON.stringify(value)}", GetTestCase_getModuleVersion(), function (value) {
    winston.info({message: 'unit_test: BEGIN nodeNumberIsSource test '});
    const result = utils.getModuleVersion(value.node )
    expect(result).to.equal(value.expectedResult)
    winston.info({message: 'unit_test: END getModuleVersion test'});
  })


  const cpu_defs = {"MICROCHIP":{
    "1":{name: "P18F2480", deviceID:"1AE0"},
    "2":{name: "P18F4480", deviceID:"1AA0"}
  }}

  function GetTestCase_setCPUName() {
    var arg1, arg2, arg3, arg4, testCases = [];
    for (var a = 1; a<= 5; a++) {
      if (a == 1) {arg1 = "MICROCHIP", arg2 = 0xE0, arg3 = 0x1A, arg4 = "P18F2480"}
      if (a == 2) {arg1 = "MICROCHIP", arg2 = 0xA0, arg3 = 0x1A, arg4 = "P18F4480"}
      if (a == 3) {arg1 = "MICROCHIP", arg2 = 0xE5, arg3 = 0x1A, arg4 = "P18F2480"}
      if (a == 4) {arg1 = "MICROCHIP", arg2 = 0xE0, arg3 = 0x1B, arg4 = undefined}
      if (a == 5) {arg1 = "ARM", arg2 = 0xE0, arg3 = 0x1A, arg4 = undefined}
      testCases.push({'cpuManufacturerName':arg1, 'param15':arg2, 'param16':arg3, 'expectedName': arg4});
    }
    return testCases;
  }

  itParam("set_CPU_name_and_ID test ${JSON.stringify(value)}", GetTestCase_setCPUName(), function (value) {
    var node = {
      "cpuManufacturerName":value.cpuManufacturerName,
      parameters:[]
      }
    node.parameters[15] = value.param15
    node.parameters[16] = value.param16
    var response = utils.set_CPU_name_and_ID(cpu_defs, node)
    winston.info({message: `unit_test: node ${JSON.stringify(node)}`});
    expect(node.cpuDeviceName).to.equal(value.expectedName)
    //expect(response).to.equal(true)
    winston.info({message: 'unit_test: END set_CPU_name_and_ID test'});
  })


  function GetTestCase_getCPUName() {
    var arg1, arg2, arg3, arg4, testCases = [];
    for (var a = 1; a<= 4; a++) {
      if (a == 1) {arg1 = "00001AE0", arg2 = "MICROCHIP", arg3 = 1, arg4 = "P18F2480"}
      if (a == 2) {arg1 = "00001AA0", arg2 = "MICROCHIP", arg3 = 2, arg4 = "P18F4480"}
      if (a == 3) {arg1 = "AAAA", arg2 = "MICROCHIP", arg3 = 3, arg4 = undefined}
      if (a == 4) {arg1 = "00001AE0", arg2 = "ARM", arg3 = 1, arg4 = undefined}
      testCases.push({'cpuDeviceID':arg1, 'cpuManufacturerName':arg2, 'cpuType':arg3, 'expectedResult': arg4});
    }
    return testCases;
  }


  itParam("get_CPU_name_from_type test ${JSON.stringify(value)}", GetTestCase_getCPUName(), function (value) {
    winston.info({message: 'unit_test: START get_CPU_name_from_type test'});
    var node = {"cpuManufacturerName":value.cpuManufacturerName, firmwareProcessorType: value.cpuType}
    //
    var result = utils.get_CPU_name_from_type(cpu_defs, value.cpuManufacturerName, value.cpuType)
    expect (result).to.equal(value.expectedResult)
    winston.info({message: 'unit_test: END get_CPU_name_from_type test'});
  })


})
