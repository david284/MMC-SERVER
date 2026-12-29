'use strict';
const winston = require('winston');		// use config from root instance
//const fs = require('fs');
//var path = require('path');
//const AdmZip = require("adm-zip");
const name = 'utilities'


// Scope:
// variables declared outside of the class are 'global' to this module only
// callbacks need a bind(this) option to allow access to the class members
// let has block scope (or global if top level)
// var has function scope (or global if top level)
// const has block scope (like let), and can't be changed through reassigment or redeclared

/*

// add separate logger just for failures
const failLogger = winston.createLogger({
  format: winston.format.printf((info) => { return info.message;}),
  transports: [
    new winston.transports.File({ filename: './Test_Results/fails.txt', level: 'error', options: { flags: 'w' } }),
  ],
});

*/


exports.decToHex = function decToHex(num, len) {return parseInt(num).toString(16).toUpperCase().padStart(len, '0');}

// get CAN ID from modified Grid Connect message
// CANID is bits 0 to 6 of the CAN Identifier
exports.getMGCCANID = function getMGCCANID(MGC_message){
	var CANID = 0;
	if (MGC_message.length > 6){
		if (MGC_message[1] == 'S'){
			// CANID is bits 0 to 6 of the 11 bit CAN Identifier
			var identifier = MGC_message.substring(2, 6);
			CANID = (parseInt(identifier, 16) >> 5) & 127
		}
	}
	return CANID
}

exports.sleep = function sleep(timeout) {
	return new Promise(function (resolve) {
		//here our function should be implemented 
		setTimeout(()=>{
			resolve();
			;} , timeout
		);
	});
};
	
//
// the meaning of nodeNumber in a CBUS/VLCB message is dependant on the opcode
// For certain opcodes, nodenumber represents the source node of the message
//
exports.nodeNumberIsSource = function nodeNumberIsSource(opCode){
  let opcodesWithSource = {
    "50":"RQNN",
    "51":"NNREL",
    "52":"NNACK",
    "59":"WRACK",
    "6F":"CMDERR",
    "70":"EVNLF",
    "74":"NUMEV",
//    "90":"ACON",
//    "91":"ACOF",
//    "93":"ARON",
//    "94":"AROF",
    "97":"NVANS",
    "98":"ASON",
    "99":"ASOF",
    "9B":"PARAN",
    "9D":"ARSON",
    "9E":"ARSOF",
    "AB":"HEARTB",
    "AC":"SD",
    "AF":"GRSP",
//    "B0":"ACON1",
//    "B1":"ACOF1",
//    "B3":"ARON1",
//    "B4":"AROF1",
    "B5":"NEVAL",
    "B6":"PNN",
    "B8":"ASON1",
    "B9":"ASOF1",
    "BD":"ARSON1",
    "BE":"ARSOF1",
    "C7":"DGN",
//    "D0":"ACON2",
//    "D1":"ACOF2",
//    "D4":"ARON2",
//    "D5":"AROF2",
    "D8":"ASON2",
    "D9":"ASOF2",
    "DD":"ARSON2",
    "DE":"ARSOF2",
    "E6":"ENACK",
    "E7":"ESD",
//    "F0":"ACON3",
//    "F1":"ACOF3",
    "F2":"ENRSP",
//    "F3":"ARON3",
//    "F4":"AROF3",
    "F6":"ACDAT",
    "F7":"ARDAT",
    "F8":"ASON3",
    "F9":"ASOF3",
    "FD":"ARSON3",
    "FE":"ARSOF3"
  }

  //winston.debug({message: name + `: nodeNumberIsSource: ${opCode} ${opcodesWithSource[opCode]}`});
  return ( opCode in opcodesWithSource) ? true : false

}

///////////////////////////////////////////////////////////////////////////////
//
// nodeConfig based functions
//

exports.getEventIdentifier = function getEventIdentifier(node, eventIndex){
  var result = undefined
  try{
    for (let eventIdentifier in node.storedEventsNI){
      if (node.storedEventsNI[eventIdentifier].eventIndex == eventIndex){
        result = eventIdentifier
      }
    }
  } catch (err) {
    winston.debug({message: name + `: getEventIdentifier: error ${err}`});
  }
  winston.debug({message: name + ': getEventIdentifier:  result ' + result})
  return result
}


exports.getEventTableIndexNI = function getEventTableIndexNI(node, eventIdentifier){
  var tableIndex = undefined
  try{
    tableIndex = node.storedEventsNI[eventIdentifier].eventIndex
  } catch {}
  winston.debug({message: name + ': getEventTableIndexNI:  result ' + tableIndex})
  return tableIndex
}


exports.getMaxNumberOfEventVariables = function getMaxNumberOfEventVariables(nodeConfig, nodeNumber){
  winston.debug({message: name + ': getMaxNumberOfEventVariables: ' + nodeNumber + ' ' + JSON.stringify(nodeConfig)});
  var number = 0
  if (nodeConfig.nodes[nodeNumber]){
    if (nodeConfig.nodes[nodeNumber].parameters){
      number = nodeConfig.nodes[nodeNumber].parameters[5]
    }
  }
  winston.debug({message: name + ': getMaxNumberOfEventVariables: result ' + number});
  return number
}


exports.createServiceEntry = function createServiceEntry(nodeConfig, nodeNumber, ServiceIndex, ServiceType, ServiceVersion, ServiceDefs){

  // all valid service indexes start from 1 - service index 0 returns count of services
  if (nodeNumber in nodeConfig.nodes) {
    if (nodeConfig.nodes[nodeNumber]["services"]) {
      if (ServiceIndex > 0) {
        let output = {
          "ServiceIndex": ServiceIndex,
          "ServiceType": ServiceType,
          "ServiceVersion": ServiceVersion,
          "diagnostics": {},
          "ESD":{1:{}, 2:{}, 3:{}}
        }

        try {
          if (ServiceDefs[ServiceType]) {
            output["ServiceName"] = ServiceDefs[ServiceType]['name']
            if (ServiceDefs[ServiceType].version){
              winston.debug({message: name + `: createServiceEntry: version `});
              // there is an entry for this version
              if (ServiceDefs[ServiceType].version[ServiceVersion]){
                winston.debug({message: name + `: createServiceEntry: version ` + ServiceVersion});
                // there are ESD bytes defined
                for (let key of Object.keys(ServiceDefs[ServiceType].version[ServiceVersion].ESD)){
                  output.ESD[key] = {"name": ServiceDefs[ServiceType].version[ServiceVersion].ESD[key].name}
                }
              }
            }
          }
          else {
            output["ServiceName"] = "service type not found in ServiceDefs"
          }
        } catch (err) {
          winston.debug({message: name + `: createServiceEntry: ` + err});
        }
        nodeConfig.nodes[nodeNumber]["services"][ServiceIndex] = output
      }
      else {
        // service index is zero, so count returned
        nodeConfig.nodes[nodeNumber]['serviceCount'] = ServiceVersion
      }
    }
    else {
      winston.warn({message: `mergAdminNode - SD: node config services does not exist for node ${nodeNumber}`});
    }
  }
  else {
    winston.warn({message: `mergAdminNode - SD: node config does not exist for node ${nodeNumber}`});
  }
}

exports.addESDvalue = function addESDvalue(nodeConfig, nodeNumber, ServiceIndex, ESDIndex, value){
  if(nodeConfig.nodes[nodeNumber]["services"][ServiceIndex].ESD == undefined){
    nodeConfig.nodes[nodeNumber]["services"][ServiceIndex]["ESD"] = {}
  }
  if(nodeConfig.nodes[nodeNumber]["services"][ServiceIndex].ESD[ESDIndex] == undefined){
    nodeConfig.nodes[nodeNumber]["services"][ServiceIndex].ESD[ESDIndex] = {}
  }
  nodeConfig.nodes[nodeNumber]["services"][ServiceIndex].ESD[ESDIndex].value = value
}


exports.createTimestamp = function createTimestamp(){
  //create timestamp for filename
  var date = new Date()
  var timestamp = date.getFullYear()  + '-' +
    (date.getMonth() + 1).toString().padStart(2, '0') + '-' +       // getMonth starts at 0
    date.getDate().toString().padStart(2, '0')  + '_' +
    date.getHours().toString().padStart(2, '0')  + '-' +
    date.getMinutes().toString().padStart(2, '0')  + '-' +
    date.getSeconds().toString().padStart(2, '0')
  return timestamp
}

exports.createDenseTimestamp = function createTimestamp(){
  //create timestamp for filename
  var date = new Date()
  var timestamp = date.getFullYear() +
    (date.getMonth() + 1).toString().padStart(2, '0') +  // getMonth starts at 0
    date.getDate().toString().padStart(2, '0') +
    date.getHours().toString().padStart(2, '0') +
    date.getMinutes().toString().padStart(2, '0') +
    date.getSeconds().toString().padStart(2, '0')
  return timestamp
}
exports.getTimestamp = function getTimestamp(){
  var time = new Date()
  var timeStamp = 
  String(time.getHours()).padStart(2, '0') + ':'
  + String(time.getMinutes()).padStart(2, '0') + ':'
  + String(time.getSeconds()).padStart(2, '0') + '.' 
  + String(time.getMilliseconds()).padStart(3, '0')
  return timeStamp
}

//
// Convert parameters 7 & 2 into text module version string
//
exports.getModuleVersion = function getModuleVersion(node){
  var version =""
  if ((node.parameters[7] != undefined) && (node.parameters[2] != undefined)){
    var minor = String.fromCharCode(node.parameters[2])
    // check if it's actually a character...
    if( minor.toUpperCase() != minor.toLowerCase() ){
      version = node.parameters[7] + String.fromCharCode(node.parameters[2])
    } else {
      // otherwise put the number in brackets
      version = node.parameters[7].toString() + '(' + node.parameters[2].toString() + ')'
    }
  }
  return version
}

//
// sets cpu name and device id from params 15 to 16
//
exports.set_CPU_name_and_ID = function set_CPU_name_from_ID(cpu_defs, node){
  winston.debug({message: `set_CPU_name_and_ID - ${node.cpuManufacturerName}`});
  var result = false
  var deviceID = undefined
  var deviceID_hex = undefined
  if (node.cpuManufacturerName == "MICROCHIP"){
    deviceID = node.parameters[15] + (node.parameters[16] << 8)
    deviceID_hex = this.decToHex(deviceID, 4)
    winston.debug({message: `set_CPU_name_and_ID - ${node.cpuManufacturerName} deviceID ${deviceID_hex}`});
  }
  try {
    if (deviceID != undefined){
      for (const device of Object.keys(cpu_defs[node.cpuManufacturerName])){
        if (cpu_defs[node.cpuManufacturerName][device].deviceID == deviceID_hex){
          node.cpuDeviceName = cpu_defs[node.cpuManufacturerName][device].name
          node.cpuDeviceID = deviceID_hex
          node.cpuDeviceType = device
          result = true
          break
        }
      }
      if (!result){
        // redo deviceID_hex with masking
        deviceID_hex = this.decToHex(deviceID & 0xFFE0, 4)
        for (const device of Object.keys(cpu_defs[node.cpuManufacturerName])){
          if (cpu_defs[node.cpuManufacturerName][device].deviceID == deviceID_hex){
            node.cpuDeviceName = cpu_defs[node.cpuManufacturerName][device].name
            node.cpuDeviceID = deviceID_hex
            node.cpuDeviceType = device
            result = true
            break
          }
        }
      }
      if (result){
        winston.debug({message: `set_CPU_name_and_ID - matched to ${node.cpuDeviceType} ${node.cpuDeviceName}` });
      } else {
        winston.debug({message: `set_CPU_name_and_ID - no match to ${deviceID_hex}` });
      }
    } else {
      winston.debug({message: `set_CPU_name_and_ID - no device ID`});
    }
  } catch{}
  return result
}


//
// looks up CPU name using cpu type
// uses discrete cpuManufacturerName & firmwareProcessorType so can be used for
// both nodes & firmware files
//
exports.get_CPU_name_from_type = function get_CPU_name_from_type(cpu_defs, cpuManufacturerName, processorType){
  winston.debug({message: `get_CPU_name_from_type ${cpuManufacturerName} ${processorType}`});
  var cpuDeviceName = undefined
  try{
    if (cpuManufacturerName == undefined){
      cpuDeviceName = cpu_defs["MICROCHIP"][processorType].name  
    } else {
      cpuDeviceName = cpu_defs[cpuManufacturerName][processorType].name
    }
  } catch{}
  winston.debug({message: `get_CPU_name_from_type ${cpuDeviceName}`});
  return cpuDeviceName
}
