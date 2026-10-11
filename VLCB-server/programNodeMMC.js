'use strict';
var winston = require('winston');		// use config from root instance
let cbusLib = require('cbuslibrary')
const EventEmitter = require('events').EventEmitter;
const utils = require('./../VLCB-server/utilities.js');

const className = 'programNode'

//=============================================================================
//
// Based on the microchip AN247 application note (see documents folder)
//
//=============================================================================


// control bit weights
const CTLBT_WRITE_UNLOCK = 1
const CTLBT_AUTO_ERASE = 4
const CTLBT_AUTO_INC = 8
const CTLBT_ACK = 16
//normal mode = CTLBT_WRITE_UNLOCK + CTLBT_AUTO_ERASE + CTLBT_AUTO_INC + CTLBT_ACK
// = 1+4+8+16      erase only disabled
const CONTROL_BITS = CTLBT_WRITE_UNLOCK + CTLBT_AUTO_ERASE + CTLBT_AUTO_INC + CTLBT_ACK

// Special Commands (SPCMD)
const SPCMD_NOP       = 0
const SPCMD_RESET     = 1
const SPCMD_INIT_CHK  = 2
const SPCMD_CHK_RUN   = 3
const SPCMD_BOOT_TEST = 4

// COMMAND_FLAGS
const FLAG_PROGRAM_CONFIG = 1
const FLAG_PROGRAM_EEPROM = 2
const FLAG_IGNORE_CPUTYPE = 4
const FLAG_PROGRAM_IN_BOOTMODE = 8


// RESPONSE codes
// 0 - not ok
// 1 - check ok acknowledge
// 2 - confirm boot mode
// 3 - unused?
// 4 - data NAK
// 5 - data ACK


// Sequence of operation
//
//  parse hex file into bootloader 'blocks' structure
//  these blocks match the 8 byte messages to be sent using CBUS
//  but only do so for requested 'areas' (e.g. FLASH, CONFIG etc..)
//  ignore any bytes if not in requested areas
//  so all blocks now created are expected to be programmed
//
//  put node into bootmode
//  send check_boot - SPCMD_BOOT_TEST (4)
//  expect response 2 - start send firmware process (||)
//
//  || set programState = STATE_SEND_DATA
//  || send intial control message SPCMD_INIT_CHK (2) with address 0000 & CONTROL_BITS
//  || then for each block.... check if continuous with previous block
//  || if not, send control message SPCMD_NOP (0) with block address & CONTROL_BITS
//  || then send next block...
//  || when all blocks sent
//  || set programState = STATE_END_SEND_DATA
//  || send control message SPCMD_CHK_RUN with check sum 
//
//  expect response message to SPCMD_CHK_RUN (now sendingFirmware == false)
//    if response 1 - download succeeded, send control message SPCMD_RESET to start firmware
//    if response 0 - download failed...
//
//  A response 1 at any time will also set ackReceived flag,
//  so the wait on transmit can be terminated early


// [KeithB 2026-09-20] extra gap after an acknowledged frame, in ms. 0 = send the next
// frame as soon as the ack is in. Raise it if a module is found to acknowledge
// before it has finished writing.
const MIN_GAP_AFTER_ACK = 0

const STATE_NULL = 0
const STATE_START = 1
const STATE_SEND_DATA = 2
const STATE_CHECK = 3
const STATE_FINISH = 4
const STATE_QUIT = 5


//
//
//
class programNode extends EventEmitter  {
  constructor(config) {
    super()
    this.config = config
    this.merg = config.readMergConfig()
    this.BOOTLOADER_DATA_BLOCKS = {}
    this.ackReceived = false
    this.resolveAck = null      // [KeithB 2026-09-20] resolves the wait in transmitCBUS when an ack arrives
    this.programState = STATE_NULL
    this.nodeCpuType = null
    this.success = false
    this.COMMAND_FLAGS = 0
    this.processedDataBytes = 0
    // set defaults for area starts
    this.area_start = {
      "BOOT": 0,
      "FLASH":0x800,
      "CONFIG":0x300000,
      "EEPROM":0xF00000
    }


    // event handler for responses from node
    // in constructor so only one instance created
    this.config.eventBus.on('GRID_CONNECT_RECEIVE', async function (data) {
      //winston.debug({message: className + `:  GRID_CONNECT_RECEIVE ${data}`})
      let cbusMsg = cbusLib.decode(data)
      try {
        if (cbusMsg.ID_TYPE == "X"){
          winston.debug({message: className + ': GRID_CONNECT_RECEIVE ' + cbusMsg.text});
          if (cbusMsg.operation == 'RESPONSE') {
            if (cbusMsg.response == 0) {
              winston.info({message: className + ': Check NOT OK received: download failed'});
              this.sendFailureToClient('Check NOT OK received: download failed')
              this.config.writeBootloaderdata("====== download failed ======");
              this.programState = STATE_QUIT
            }
            if (cbusMsg.response == 1) {
              //this.ackReceived = true
              this.markAckReceived()    // [KeithB 2026-09-20]
              if (this.programState == STATE_CHECK){
                this.programState = STATE_FINISH
                winston.info({message: className + ': Check OK received: Sending reset'});
                var msg = cbusLib.encode_EXT_PUT_CONTROL('000000', CONTROL_BITS, SPCMD_RESET, 0, 0)
                await this.transmitCBUS(msg, 80)
                this.success = true
                // 'Success:' is a necessary string in the message to signal the client it's been successful
                this.sendSuccessToClient('Success: programing completed')
                this.config.writeBootloaderdata("====== download succeded ======");
                this.programState = STATE_QUIT
              } else {
                winston.debug({message: 'programNode: ACK received'});
              }
            }
            if (cbusMsg.response == 2) {
              winston.info({message: className + ': BOOT MODE Confirmed received:'});
              if (this.programState != STATE_SEND_DATA){
                await this.send_bootloader_data(this.COMMAND_FLAGS)
              }
            }
            if (cbusMsg.response == 5) {
              //this.ackReceived = true
              this.markAckReceived()    // [KeithB 2026-09-20]
              winston.debug({message: className + ': DATA_ACK received'});
            }
          }
        }
      } catch (err){
        winston.debug({message: className + ': event handler: ' + err});
      }
    }.bind(this))

  } // end constructor
    
  // sets any cpu dependent values at run time
  // separate method so can be called from unit tests
  //
  setCpuType(cpuType){
    this.nodeCpuType = cpuType
    // modify EEPROM START for certain cpu's
    if (this.nodeCpuType == 23){ this.area_start.EEPROM = 0x380000 }         // start for 18F27Q83
  }

  /** actual download function
  * @param NODENUMBER
  * @param CPUTYPE
  * @param FLAGS
  * @param INTEL_HEX_STRING
  * Flags
  * 1 = Program CONFIG
  * 2 = Program EEPROM
  * 4 = Ignore CPUTYPE
  * 8 = program in BootMode
  */

  //
  // defined values
  // 0x820 - param 1 - manufacturerID 
  // 0x821 - param 2 - minor version number
  // 0x822 - param 3 - module ID
  // 0x826 - param 7 - major version number
  // 0x827 - param 8 - flags
  // 0x828 - param 9 - cpu type
  // 0x82A - 0x82D - params 11 to 14 - load address
  // 0x833 - param 20 - beta number
  //
  getFirmwareInformation(INTEL_HEX_STRING){
    let data = {"valid":false}
    winston.debug({message: className + `: getFirmwareInformation: data ${JSON.stringify(data)}`});
    try{
      if (this.parseHexFile(INTEL_HEX_STRING)){
        if(this.BOOTLOADER_DATA_BLOCKS[0x820]){
          data["manufacturerID"] = this.BOOTLOADER_DATA_BLOCKS[0x820][0]
          data["moduleID"] = this.BOOTLOADER_DATA_BLOCKS[0x820][2]
          data["moduleIdentifier"] = utils.decToHex(data.manufacturerID,2) + utils.decToHex(data.moduleID,2)
          data["versionNumber"] = this.BOOTLOADER_DATA_BLOCKS[0x820][6] +
							String.fromCharCode(this.BOOTLOADER_DATA_BLOCKS[0x820][1])
          data["flags"] = this.BOOTLOADER_DATA_BLOCKS[0x820][7]    
          data["bootable"] = (this.BOOTLOADER_DATA_BLOCKS[0x820][7] & 0x08) ? "yes" : "no"
        }
        if(this.BOOTLOADER_DATA_BLOCKS[0x828]){
          data["targetCpuType"] = this.BOOTLOADER_DATA_BLOCKS[0x828][0]
          data["loadAddress"] = "0x" +utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][5],2)
            + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][4],2)
            + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][3],2)
            + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][2],2)
        }
        if(this.BOOTLOADER_DATA_BLOCKS[0x830]){
          data["manufacturer"] = this.BOOTLOADER_DATA_BLOCKS[0x830][2]
          data["betaNumber"] = this.BOOTLOADER_DATA_BLOCKS[0x830][3]
        }
        data.valid = true
        if(data["targetCpuType"]){
          data["targetCpuName"] = utils.get_CPU_name_from_type(
            this.merg.cpu_defs, 
            this.merg.cpuManufacturerName[data["manufacturer"]], 
            data["targetCpuType"])
        }
      }    
    } catch (err){
      winston.error({message: className + `: getFirmwareInformation: ${err}`});    
    }
    winston.debug({message: className + `: getFirmwareInformation: return ${JSON.stringify(data)}`});
    if (data.valid != true){
      let data = {
        message: "Firmware hex file read failed",
        type: "warning",
        timeout: 0
      }
      this.config.eventBus.emit ('SERVER_NOTIFICATION', data) 
    }
    return data
  }

  getLoadAddress(){
    let value = "0x800"
    try{
    value = "0x" +utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][5],2)
      + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][4],2)
      + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][3],2)
      + utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[0x828][2],2)
    } catch (err){
      winston.error({message: className + `: getLoadAddress: ${err}`});
    }
    return value
  }

  async program (NODENUMBER, CPUTYPE, FLAGS, INTEL_HEX_STRING) {
    this.success = false
    this.nodeNumber = NODENUMBER
    this.programState = STATE_START
    this.TxCount = 0
    this.dataCount = 0
    this.assembledDataCount = 0
    this.COMMAND_FLAGS = FLAGS
    this.calculatedHexChecksum = '0000'
    this.ackReceived = false

    // set any cpu dependent values
    this.setCpuType(CPUTYPE)
    // can now use the values from setCpuType
    this.config.writeBootloaderdata("****** Start download ******");
    this.config.writeBootloaderdata("CPU TYPE    : " + this.nodeCpuType);
    this.config.writeBootloaderdata("FLASH  Start: " + utils.decToHex(this.area_start.FLASH, 8));
    this.config.writeBootloaderdata("CONFIG Start: " + utils.decToHex(this.area_start.CONFIG, 8));
    this.config.writeBootloaderdata("EEPROM Start: " + utils.decToHex(this.area_start.EEPROM, 8));

    //
    //
    if (this.parseHexFile(INTEL_HEX_STRING)){
      winston.debug({message: 'programNode: parseHexFile success'})
      this.config.writeBootloaderdata("ProcessedDataBytes: " + this.processedDataBytes);

      if (this.COMMAND_FLAGS & FLAG_IGNORE_CPUTYPE) {
        this.sendMessageToClient('CPUTYPE ignored')
      } else {
        if (this.checkCPUTYPE (CPUTYPE) != true) {
          winston.debug({message: 'programNode: >>>>>>>>>>>>> cpu check: FAILED'})
          this.sendFailureToClient('CPU mismatch')
          this.config.writeBootloaderdata('>>>>>> CPU mismatch');
          this.programState = STATE_QUIT
        }
      }
      winston.debug({message: 'programNode: parseHexFile success 2'})

      if (this.programState != STATE_QUIT){
        // not quiting, so proceed...
        if (this.COMMAND_FLAGS & FLAG_PROGRAM_IN_BOOTMODE) {
          // already in boot mode, so proceed with download
          winston.debug({message: 'programNode: already in BOOT MODE: starting download'});
          await this.send_bootloader_data(this.COMMAND_FLAGS)
        } else {
          // set boot mode
          var msg = cbusLib.encodeBOOTM(NODENUMBER)
          await this.transmitCBUS(msg, 80)
          this.sendBootModeToClient("BootMode requested...")
          
          // need to allow a small time for module to go into boot mode
          await utils.sleep(100)
          var msg = cbusLib.encode_EXT_PUT_CONTROL('000000', CONTROL_BITS, SPCMD_BOOT_TEST, 0, 0)
          await this.transmitCBUS(msg, 80)
        }
      }    

    } else {
      // failed parseHexFile
      winston.warn({message: className + ': parseFileHex failed:'});
      this.sendFailureToClient('Failed: file parsing failed')
      this.config.writeBootloaderdata('>>>>>> file parsing failed');
      this.programState = STATE_QUIT
    } // end if parseHexFileA...

    var startDate = Date.now()
    // abort if not completed by 5 minutes (300,000)
    while(startDate + 300000 > Date.now()){
      await utils.sleep(10)
      // terminate early if quit
      if(this.programState == STATE_QUIT) {break}
    }
    this.config.writeBootloaderdata("====== End download ======");
    await utils.sleep(300)  // allow time for last messages to be sent

  } /// end program method
  
  //
  //
  async send_bootloader_data(FLAGS){
    winston.info({message: className + `: send_bootloader_data: ${FLAGS}` });
    this.programState = STATE_SEND_DATA
    this.last_block_address = null

    // start with SPCMD_INIT_CHK
    var msgData = cbusLib.encode_EXT_PUT_CONTROL('000000', CONTROL_BITS, SPCMD_INIT_CHK, 0, 0)
    winston.debug({message: className + ': sending SPCMD_INIT_CHK: ' + msgData});
    await this.transmitCBUS(msgData, 80)
    
    let loadAddress = parseInt(this.getLoadAddress(), 16)
    // note that ECMAScript 2020 defines ordering for 'for in', so no need to re-order
    for (const block in this.BOOTLOADER_DATA_BLOCKS) {
      if ( block >= loadAddress ){
        //winston.debug({message: `programNode: send_bootloader_data: ${block}` });
        await this.send_block(block)
      } else {
        //winston.debug({message: `programNode: skip block: ${block} ${loadAddress}` });
      }
    }

    await utils.sleep(1000) // allow time for any acknowledge from sending data to be received

    // now change state so next acknowledge will be processed as check command ack
    this.programState = STATE_CHECK
    
    // Verify Checksum - send check command
    // 00049272: Send: :X00080004N000000000D034122;
    winston.info({message: className + ': Sending Check firmware'});
    winston.info({message: className + ': calculatedHexChecksum ' + this.calculatedHexChecksum });

    this.sendMessageToClient('FIRMWARE: checksum: 0x' + this.calculatedHexChecksum + ' length: ' + this.dataCount)
    this.config.writeBootloaderdata("Calculated checksum: " + this.calculatedHexChecksum);
    this.config.writeBootloaderdata("Data length: " + this.dataCount);

    var msgData = cbusLib.encode_EXT_PUT_CONTROL('000000', CONTROL_BITS, SPCMD_CHK_RUN, parseInt(this.calculatedHexChecksum.substr(2,2), 16), parseInt(this.calculatedHexChecksum.substr(0,2),16))
    await this.transmitCBUS(msgData, 60)

  }

  //
  //
  async send_block(block_address){  
    let area = this.getArea(block_address)
    // be careful to ensure value is numeric before addition
    if (block_address != parseInt(this.last_block_address) + 8){
      await this.start_new_segment(block_address)
    }
    
    let string = area + " : " + utils.decToHex(block_address,8) + " "
    for (let i=0; i<this.BOOTLOADER_DATA_BLOCKS[block_address].length; i++ ){
      string += utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[block_address][i],2) + ' '
    }
    winston.info({message: `programNode: send_bootloader_data: ${string}` });
    this.config.writeBootloaderdata( string);
    this.last_block_address = block_address

    this.calculatedHexChecksum = this.arrayChecksum(this.BOOTLOADER_DATA_BLOCKS[block_address], this.calculatedHexChecksum)

    var msgData = cbusLib.encode_EXT_PUT_DATA(this.BOOTLOADER_DATA_BLOCKS[block_address])
    winston.debug({message: `programNode: sending ${area} data: ${msgData}` });
    await this.transmitCBUS(msgData, 60)
    this.dataCount += 8

    if (true) {
      // report progress every 16 messages (128 bytes)
      var progress = (this.dataCount / this.assembledDataCount) * 100
      var text = `Progress: ${area} ${utils.decToHex(block_address, 6)} : ${Math.round(progress)}%`
      this.sendBootModeToClient(text)
    }

  }

  //
  //
  async start_new_segment(block){
    winston.info({message: `programNode: send_bootloader_data: new data segment: ${utils.decToHex(block, 8)}` });
    var msgData = cbusLib.encode_EXT_PUT_CONTROL(utils.decToHex(block, 6), CONTROL_BITS, SPCMD_NOP, 0, 0)
    winston.debug({message: 'programNode: sending segment address: ' + msgData});
    await this.transmitCBUS(msgData, 60)
    this.config.writeBootloaderdata("++++++ New segment " + utils.decToHex(block, 8));
  }

  //
  // function to add the contents of an input array to an existing two's complement checksum
  // this is so we can build up a single checksum from multiple arrays of data
  //
  arrayChecksum(array, start) {
    winston.debug({message: 'programNode: arrayChecksum: array length = ' + array.length});
    var checksum = 0;
      if ( start != undefined) {
        // convert back from two's complement in hexadecimal..
          checksum = (parseInt(start, 16) ^ 0xFFFF) + 1;
      }
      // add contents of the array to the checksum
      for (var i = 0; i <array.length; i++) {
        checksum += array[i]
        checksum = checksum & 0xFFFF        // trim to 16 bits
      }
      // and convert resulting checksum back to two's complement in hexadecimal
      var checksum2C = utils.decToHex((checksum ^ 0xFFFF) + 1, 4)
      winston.debug({message: 'programNode: arrayChecksum: ' + checksum2C});
      return checksum2C
  }


  //
  // returns true or false
  // populates BOOTLOADER_DATA_BLOCKS structure
  //
  parseHexFile(intelHexString) {
    this.BOOTLOADER_DATA_BLOCKS = {}
    this.ExtendedLinearAddress = 0
    var result = false      // end result
    this.processedDataBytes = 0

    this.sendMessageToClient('Parsing file')
//        winston.debug({message: 'programNode: parseHexFile - hex ' + intelHexString})

    const lines = intelHexString.toString().split(':');
    winston.debug({message: 'programNode: parseHexFile - line count ' + lines.length})

    for (var i = 1; i < lines.length; i++) {
      winston.debug({message: 'programNode: parseHexFile - line :' + lines[i]})
      // replace MARK symbol lost due to split
      result = this.decodeLine(':' + lines[i])
      if (result == false) {
        winston.info({message: `programNode: parseHexFile: line fault` });
        break
      }
    }

    winston.info({message: className + ': parseHexFile: result: ' + result});
    if (result){
      //winston.info({message: `programNode: parseHexFile: ${JSON.stringify(this.BOOTLOADER_DATA_BLOCKS)}` });
      for (const block in this.BOOTLOADER_DATA_BLOCKS) {
        let string = ""
        for (let i=0; i<this.BOOTLOADER_DATA_BLOCKS[block].length; i++ ){
          string += utils.decToHex(this.BOOTLOADER_DATA_BLOCKS[block][i],2) + ' '
        }
        winston.debug({message: `programNode: parseHexFile: BOOTLOADER_DATA_BLOCK: ${utils.decToHex(block,8)} ${string}` });
      } 
      this.sendMessageToClient('Parsing file completed - ready')
    } else {
        winston.info({message: `programNode: parseHexFile: fault - no result` });
    }

    return result
  }


  //
  //
  //
  checkCPUTYPE (nodeCPU) {
    //
    // parameters start at offset 0x820 in the firmware download
    // cpu type is a byte value at 0x828
    //
    var targetCPU =null
    if(this.BOOTLOADER_DATA_BLOCKS[0x828]){
      targetCPU = this.BOOTLOADER_DATA_BLOCKS[0x828][0]
    }
    winston.info({message: 'programNode: >>>>>>>>>>>>> cpu check: selected target: ' + nodeCPU + ' firmware target: ' + targetCPU})
    if (nodeCPU == targetCPU) {return true}
    else {return false}    
  }    

  //
  // The following advice is from Mike Boltons bootloader notes:
  //   The bootloader requires time to program the PIC memory bytes. There is no handshake.
  //   The PC program should have delays of 10millisecs between program data frames
  //   and 50millisecs between config and EEPROM data frames.  
  //
  // [KeithB 2026-09-20] original transmitCBUS kept below for reference. The polling loop
  // slept on setTimeout, which on Windows rounds up to the ~15.6 ms system tick,
  // so an acknowledged frame still waited 7-21 ms. The replacement waits on a
  // promise the receive handler resolves, raced against the same fixed delay,
  // so a bootloader that does not acknowledge sees exactly the old timing.
  //
//  async transmitCBUS(msg, delay)
//  {
//    if (delay == undefined){ delay = 50}
//    this.ackReceived = false  // set to false before writing
//    //winston.debug({message: name + `: CBUS Transmit ${this.TxCount} ${msg}`})
//    winston.debug({message: name + `:  GRID_CONNECT_SEND ${cbusLib.decode(msg).text}`})
//    this.config.eventBus.emit ('GRID_CONNECT_SEND', msg)
//
//    // need to add a delay between write to the module
//    //
//    var startTime = Date.now()
//    await utils.sleep(5) // always allow at least 5mSecs anyway
//    while (((Date.now() - startTime) < delay) && (this.ackReceived == false)){
//      await utils.sleep(0)    // allow task switch (potentially takes a while anyway )
//    }       
//    winston.debug({message: name + `: CBUS Transmit time ${(Date.now() - startTime)} msg count ${this.TxCount++}`})
//  }

  async transmitCBUS(msg, delay)
  {
    if (delay == undefined){ delay = 50}
    this.ackReceived = false  // set to false before writing
    // the receive handler resolves this when an ack arrives
    let ackPromise = new Promise((resolve) => { this.resolveAck = resolve })
    winston.debug({message: className + `:  GRID_CONNECT_SEND ${cbusLib.decode(msg).text}`})
    this.config.eventBus.emit ('GRID_CONNECT_SEND', msg)

    // wait for the ack, or for the full delay if none comes
    //
    var startTime = Date.now()
    let timer = null
    let timeoutPromise = new Promise((resolve) => { timer = setTimeout(resolve, delay) })
    await Promise.race([ackPromise, timeoutPromise])
    clearTimeout(timer)
    this.resolveAck = null
    if (this.ackReceived && (MIN_GAP_AFTER_ACK > 0)) {
      await utils.sleep(MIN_GAP_AFTER_ACK)
    }
    winston.debug({message: className + `: CBUS Transmit time ${(Date.now() - startTime)} msg count ${this.TxCount++}`})
  }

  //
  // [KeithB 2026-09-20] called by the receive handler for every acknowledging response
  //
  markAckReceived() {
    this.ackReceived = true
    if (this.resolveAck != null) {
      this.resolveAck()
      this.resolveAck = null
    }
  }


  sendMessageToClient(text) {this.emitMessageToClient('Pending', text)}
  sendSuccessToClient(text) {this.emitMessageToClient('Success', text)}
  sendFailureToClient(text) {this.emitMessageToClient('Failure', text)}
  sendBootModeToClient(text) {this.emitMessageToClient('BootMode', text)}

  emitMessageToClient(status, text) {
    const data = {
      "status": status,
      "nodeNumber": this.nodeNumber,
      "text": text 
    }
    this.emit('programNode_progress', data)
    winston.debug({message: 'programNode: Emit: ' + JSON.stringify(data)})
  }

  //
  // This method takes a line from an intel formatted hex file
  // and builds a collection of arrays with the equivalent binary data
  // ready to downloaded to a node
  // returns true on success, false on failure
  //
  decodeLine(line){

    if (line.length < 11 ){
      winston.error({message: 'programNode: READ LINE: line too short (<11) ' + line});
      return false;
    }
    // now lets look at the line we're given
    // but beware there is likely to be unwanted 'End of Line' characters
    // So calculate length of valid content
    var RECLEN = parseInt(line.substr(1,2), 16)
    var OFFSET = parseInt(line.substr(3,4), 16)
    var RECTYP = parseInt(line.substr(7,2), 16) 
    let dataLength = RECLEN*2
    var data = line.substr(9, dataLength)
    var CHKSUM = parseInt(line.substr(9 + dataLength, 2), 16)
    winston.debug({message: 'programNode: READ LINE: '
      + ' RECLEN ' + RECLEN 
      + ' OFFSET ' + utils.decToHex(OFFSET, 4) 
      + ' RECTYP ' + RECTYP 
      + ' data ' + data
      + ' CHKSUM ' + CHKSUM});

      // work out length of line for checksum purposes
      let lineLength = (9 + dataLength + 2)  

      // if actual length of line is less than calculated, then fail
      if (line.length < lineLength ){
        winston.error({message: 'programNode: READ LINE: line too short for RECLEN ' + line});
        return false;
      }  

    if (lineLength > 0 ){
      // test the checksum to see if the line is valid
      // Start at index 1 to ignore the MARK symbol at index 0
      var lineChecksum = 0x00
      for (var i = 1; i < lineLength; i += 2) {
        lineChecksum += parseInt(line.substr(i, 2), 16)
        lineChecksum &= 0xFF
      }
      if (lineChecksum != 0) {
        winston.error({message: 'programNode: READ LINE: checksum error ' + lineChecksum});
        return false;
      }
    } else {
      // wasn't a valid linelength, so fail
      winston.error({message: 'programNode: READ LINE: invalid calculated length ' + line});
      return false;    
    }

    // ok, line is valid so start processing it
    winston.debug({message: className + `: READ LINE: line valid ${line}`});

    //
    // Area's are used to describe the type of content, and have no effect on addressing
    // Blocks are continuous 'runs' of data, if there's a gap, then start a new block
    // but the output array is padded out to a pre-defined size
    // so if the gap is small, and within the padded area (or +1), then treat as continuous
    //

    switch (RECTYP){
      case 0:
        winston.debug({message: 'programNode: line decode: Data Record: '});
        for (let i =0; i < data.length/2; i++){
          var absoluteAddress = this.ExtendedLinearAddress + OFFSET + i
          var dataByte = parseInt(data[i*2]+data[i*2+1], 16)
          this.processDataByte(absoluteAddress, dataByte)
        }
        winston.debug({message: 'programNode: line decode: Data Record processed: '});
        break;
      case 1:
        winston.debug({message: 'programNode: line decode: End of File Record:'});
        break;
      case 2:
        winston.warn({message: 'programNode: line decode: Extended Segment Address Record:'});
        break;
      case 3:
        winston.warn({message: 'programNode: line decode: Start Segment Address Record:'});
        break;
      case 4:
        this.ExtendedLinearAddress = parseInt(data, 16)<<16 + OFFSET
        winston.debug({message: 'programNode: line decode: ExtendedLinearAddress: ' 
          + utils.decToHex(this.ExtendedLinearAddress,8)
        });
        break;
      case 5:
        winston.warn({message: 'programNode: line decode: Start Linear Address Record:'});
        break;
      default:
        winston.debug({message: 'programNode: line decode: unknown record type '})
    }
    return true
  }

  // Build up the Bootloader blocks structure
  // but only use the area's requested (FLAGS)
  // the 8 byte block directly maps onto the bootloader messages
  // Pairs of blocks are always created, as the PIC bootloader needs 16 bytes
  //
  processDataByte(absoluteAddress, dataByte){
    //winston.debug({message: `programNode: processDataByte: ${utils.decToHex(absoluteAddress, 8)} ${utils.decToHex(dataByte, 2)}` })
    if (this.checkValidArea(absoluteAddress)){
      let block = (absoluteAddress & 0xFFFFFFF8)  // calculate 8 byte block start address
      if (this.BOOTLOADER_DATA_BLOCKS[block] == undefined){

        // bit of a hack for CANCOMPUTE rulesets - the memory space used 0x7900 to 0x7FFF all needs to be blanked
        if (block == 0x7900) {
          for (let i = block; i < 0x7FFF; i += 8) {
            this.BOOTLOADER_DATA_BLOCKS[i] = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]
            this.assembledDataCount += 8
          }
        } else {
          // do a pair of 8 bytes blocks - 16 bytes
          let block1 = (absoluteAddress & 0xFFFFFFF0)
          let block2 = (absoluteAddress & 0xFFFFFFF0) + 8
          // fill new block with FF's
          this.BOOTLOADER_DATA_BLOCKS[block1] = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]
          this.BOOTLOADER_DATA_BLOCKS[block2] = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]
          winston.debug({message: `programNode: processDataByte:  new block ${utils.decToHex(block1, 8)}` })
          winston.debug({message: `programNode: processDataByte:  new block ${utils.decToHex(block2, 8)}` })
          this.assembledDataCount += 16
        }
      }
      this.BOOTLOADER_DATA_BLOCKS[block][absoluteAddress & 7] = dataByte
      this.processedDataBytes++
    }
  }

  //
  //
  checkValidArea(absoluteAddress){
    // always do FLASH
    if ((absoluteAddress >= this.area_start.FLASH) && (absoluteAddress < this.area_start.CONFIG)){
      return true
    }
    if (this.COMMAND_FLAGS & FLAG_PROGRAM_CONFIG){
      if ((absoluteAddress >= this.area_start.CONFIG) && (absoluteAddress < this.area_start.EEPROM)){
        return true
      }
    }
    if (this.COMMAND_FLAGS & FLAG_PROGRAM_EEPROM){
      if (absoluteAddress >= this.area_start.EEPROM){
        return true
      }
    }
    return false
  }

  //
  // work out which area the absolute address is in
  //
  getArea(absoluteAddress){
    let area = 'BOOT' 
    if      (absoluteAddress >= this.area_start.EEPROM) { area = 'EEPROM' }
    else if (absoluteAddress >= this.area_start.CONFIG) { area = 'CONFIG' }
    else if (absoluteAddress >= this.area_start.FLASH) { area = 'FLASH' }
    //winston.debug({message: `programNode: getArea: ${absoluteAddress} ${area}`});
    return area
  }

};

module.exports = (config) => { return new programNode(config) } 
