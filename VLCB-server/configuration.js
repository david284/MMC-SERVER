'use strict';
const winston = require('winston');		// use config from root instance
const fs = require('fs');
const jsonfile = require('jsonfile')
const path = require('path');
const AdmZip = require("adm-zip");
const EventEmitter = require('events').EventEmitter;
const name = 'configuration'
const os = require("os");
const utils = require('./../VLCB-server/utilities.js');


// Scope:
// variables declared outside of the class are 'global' to this module only
// callbacks need a bind(this) option to allow access to the class members
// let has block scope (or global if top level)
// var has function scope (or global if top level)
// const has block sscope (like let), and can't be changed through reassigment or redeclared


//
// Modules are stored in two directories
// module descriptors published in the distribution are found in <this.systemConfigPath>/modules
// ( typically /VLCB-server/config/modules )
// User loaded module descriptors are kept in an OS specific folder
//

const className = "configuration"

const defaultLayoutData = {
  "layoutDetails": {
    "title": "DEFAULT LAYOUT",
    "subTitle": "",
    "baseNodeNumber": 256
  },
  "nodeDetails": {},
  "eventDetails": {}
  }

  /////////////////////////////////////////////////////////////////////////////
  //
  // There are three main directory paths in use
  //
  // 'systemDirectory' is where the actual code is located, and will be overwritten
  // By an application update, and is where system supplied configurations are stored
  //
  // 'appStorageDirectory' is where application settings are stored in the appSettings.json file, and is preserved
  // over an application update. This is OS dependant
  //
  // 'currentUserDirectory' is used to store user supplied settings
  // This is OS dependant, and may be set to a custom value in the appSettings.json file
  //
  /////////////////////////////////////////////////////////////////////////////


class configuration {

  constructor(systemDirectory, logsPath) {
    //                        012345678901234567890123456789987654321098765432109876543210
		winston.debug({message:  '----------------- configuration Constructor ----------------'});
		winston.debug({message:  '--- system path: ' + systemDirectory});
		winston.debug({message:  '--- logs path: ' + logsPath});
    
    this.systemDirectory = systemDirectory
    this.systemConfigPath = path.join(systemDirectory, "config")
    
    this.logsPath = logsPath
    this.bustrafficPath = path.join(this.logsPath, "bustraffic.txt")
    this.bootloaderDataPath = path.join(this.logsPath, "bootloaderData.txt")

    this.bustrafficLogStream = fs.createWriteStream(this.bustrafficPath, {flags: 'a+'});
    this.bootloaderDataLogStream = fs.createWriteStream(this.bootloaderDataPath, {flags: 'a+'});
    this.eventBus = new EventEmitter();
    this.userModuleDescriptorFileList = []
    this.systemModuleDescriptorFileList = []
    this.createDirectories(systemDirectory)
    winston.debug({message:  name + ': appSettings: '+ JSON.stringify(this.appSettings)});

    this.cpu_devices = this.readConfigFile("cpu_definitions.json")
	} // end constructor

  //
  // Attempt to create all three directories needed
  //   appStorageDirectory - OS dependant
  //   systemConfigPath - needed to store runtime configs
  //   currentUserDirectory - typically appStorageDirectory, but can be changed (Custom)
  // should only create (& populate if appropriate) if directory doesn't exist
  //
  createDirectories(){
    // create a single user directory, based on OS platform
    try{
      // Create appStorage & create appSettings file is either don't exist
      // will set appStorageDirectory
      this.createAppStorage()
      this.createAppSettingsFile(this.appStorageDirectory)
      // now read appSettings from AppStorage, as its content may affect subsequent actions
      this.readAppSettings()
      //
      this.createDirectory(this.systemConfigPath)
      // decide which directory to use for 'USER' content
      if (this.appSettings.userDataMode == 'CUSTOM' ){ this.currentUserDirectory = this.appSettings.customUserDirectory }
      else { this.currentUserDirectory = this.appStorageDirectory }    
      winston.info({message: className + `: currentUserDirectory: ` + this.currentUserDirectory});
      // and default layout exists (creates directory if not there also)
      this.createLayoutFile(this.currentUserDirectory, defaultLayoutData.layoutDetails.title)

      if (!fs.existsSync(this.logsPath)) {
        fs.mkdirSync(this.logsPath)
      }

    } catch (err){
      winston.error({message:  name + ': createDirectories: '+ err});
    }
  }


  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // appSettings methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------

  readAppSettings(){
    winston.info({message: className + ` readAppSettings` });
    try{
      this.appSettings = jsonfile.readFileSync(path.join(this.appStorageDirectory, 'appSettings.json'))
      winston.info({message: className + ` readAppSettings ` + JSON.stringify(this.appSettings) });
      let appSettingsNeedToBeSaved = false
      if(this.appSettings.userDataMode == undefined){
        this.appSettings.userDataMode = 'APP'
        appSettingsNeedToBeSaved = true
      }
      if(this.appSettings.customUserDirectory == undefined){
        this.appSettings.customUserDirectory = ''
        appSettingsNeedToBeSaved = true
      }
      if(this.appSettings.archiveLogsLimit == undefined){
        this.appSettings.archiveLogsLimit = 20
        appSettingsNeedToBeSaved = true
      }
      if(appSettingsNeedToBeSaved){
        this.writeAppSettings()
      }

    } catch(err){
      var text = "Failed to load " + path.join(this.appStorageDirectory, 'appSettings.json') + " - check file is valid JSON"
      winston.error({message: className + `: readAppSettings: ` + text})
      winston.error({message: className + `: readAppSettings: ` + err})
    }
  }

  // update current appSettings file
  writeAppSettings(){
    winston.debug({message: className + ` writeAppSettings` });
    try{
      jsonfile.writeFileSync(path.join(this.appStorageDirectory, 'appSettings.json'), this.appSettings, {spaces: 2, EOL: '\r\n'})
    } catch(err){
      winston.info({message: className + `: writeAppSettings: ` + err});
    }
  }

  readBinaryFile(directory, fileName){
    winston.info({message: className + ` readFile ` + fileName });
    var filePath = path.join(directory, fileName)
    winston.debug({message: className + ` readFile: ` + filePath });
    var data = null
    try{
      //data = btoa(fs.readFileSync(filePath))
      data = fs.readFileSync(filePath)
    } catch(err){
      winston.info({message: className + `: readFile: ` + err});
    }
    return data
  }

  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // Archive methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------

  async archiveLogs(){
    winston.info({message: name + `: archive logs`});
    await utils.sleep(100)   // allow a bit of time for message to be written
    const zip = new AdmZip();

    // create filename
    const archiveFile = 'logs_' + utils.createDenseTimestamp() + '.zip'

    // get list of files in logs folder
    var list = fs.readdirSync(this.logsPath).filter(function (file) {
      return fs.statSync(path.join(this.logsPath, file)).isFile();
    },(this));

    // now add all files in list to zip
    try{
      list.forEach(logFile => {
        winston.info({message: name + `: archive: ` + path.join(this.logsPath, logFile)});
        zip.addLocalFile(path.join(this.logsPath, logFile))
      })
      // create archive folder if it doesn't exist
      let archiveFolderName = path.join(this.appStorageDirectory, 'archives')
      try {
        if (!fs.existsSync(archiveFolderName)) {
          fs.mkdirSync(archiveFolderName)
        }
        archiveFolderName = path.join(archiveFolderName, 'logs')
        if (!fs.existsSync(archiveFolderName)) {
          fs.mkdirSync(archiveFolderName)
        }
      } catch (err) {
        winston.error({message: name + `: ArchiveLogs: ${err}`});
      }
      // now write zip to disk
      zip.writeZip(path.join(archiveFolderName, archiveFile));
    } catch(err){
      winston.error({message: name + `: ArchiveLogs: ${err}`});
    }
    // make sure we limit how many are written
    this.limitNumberOfArchivedLogs()
    winston.info({message: name + `: ArchiveLogs: archive saved ${archiveFile}`});
  }

  //
  //
  limitNumberOfArchivedLogs(){
    try{
      let list = this.getArchivedLogsList()
      //winston.info({message: name + `: limitNumberOfArchivedLogs: ${list}`});
      let count = list.length - this.appSettings.archiveLogsLimit
      for (let i=0; i<count; i++){
        var filePath = path.join(this.appStorageDirectory, 'archives', 'logs', list[i] )
        fs.rmSync(filePath, { recursive: true }) 
        winston.info({message: name + `: limitNumberOfArchivedLogs deleted: ${filePath}`});
      }
    } catch (err){
      winston.error({message: name + `: limitNumberOfArchivedLogs: ${err}`});      
    }
  }

  //
  //
  getArchivedLogsList(){
    winston.debug({message: className + `: getArchivedLogsList:`});
    try{
      if (this.currentUserDirectory){
        var achivedLogsFolder = path.join(this.appStorageDirectory, 'archives', 'logs')
        winston.debug({message: className + `: getArchivedLogsList: achivedLogsFolder ` + achivedLogsFolder});
        if (!fs.existsSync(achivedLogsFolder)){
          // doesn't exist, so create
          this.createDirectory(achivedLogsFolder)      
        }
        var list = fs.readdirSync(achivedLogsFolder).filter(function (file) {
          return fs.statSync(path.join(achivedLogsFolder, file)).isFile();
        },(this));
        winston.debug({message: className + `: getArchivedLogsList: ` + list});
        list.sort((a, b) => a - b)
        return list
      }
    } catch (err){
      winston.error({message: className + `: getArchivedLogsList: ` + err});
    }
  }

  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // backup methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------

  //
  // 
  deleteNodeBackup(layoutName, nodenumber, filename){
    winston.info({message: className + ` deleteNodeBackup ${layoutName} ${nodenumber} ${filename}` });
    if ((filename != undefined) && (filename.length > 0)){
      var filePath = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups', 'Node' + nodenumber, filename)
      winston.debug({message: className + ` deleteNodeBackup: ` + filePath });
      try{
        fs.rmSync(filePath, { recursive: true }) 
      } catch(err){
        winston.info({message: className + `: deleteNodeBackup: ` + err});
      }
    } else {
      winston.info({message: className + `: deleteNodeBackup: invalid filename`});
    }
  }

  //
  // 
  readNodeBackup(layoutName, nodeNumber, filename){
    winston.info({message: className + ` readNodeBackup ` + filename });
    var filePath = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups', 'Node' + nodeNumber, filename)
    winston.debug({message: className + ` readNodeBackup: ` + filePath });
    var file = null
    try{
      file = jsonfile.readFileSync(filePath)
    } catch(err){
      winston.info({message: className + `: readNodeBackup: ` + err});
    }
    return file
  }

  //
  // Writes supplied file into backup folder
  //
  writeNodeBackupFile(layoutName, nodeNumber, fileName, backupFile){
    winston.debug({message: className + `: writeNodeBackupFile: ${fileName} `});
    try{
      var backupFolder = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups', 'Node' + nodeNumber)
      // now create current backup folder if it doesn't exist
      this.createDirectory(backupFolder)
      var filePath = path.join(backupFolder, fileName)
      jsonfile.writeFileSync(filePath, backupFile, {spaces: 2, EOL: '\r\n'})
    }catch (error) {
      winston.error({message: className + `: writeFile: ${error}` });
    }
  }



  //
  //
  getListOfNodeBackups(layoutName, nodeNumber){
    winston.debug({message: className + `: getListOfNodeBackups:`});
    try{
      // logical AND (&&)
      if ((layoutName) && (nodeNumber)){
        if (this.currentUserDirectory){
          var backupFolder = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups', 'Node' + nodeNumber)
          if (!fs.existsSync(backupFolder)){
            // doesn't exist, so create
            this.createDirectory(backupFolder)      
          }
          var list = fs.readdirSync(backupFolder).filter(function (file) {
            return fs.statSync(path.join(backupFolder, file)).isFile();
          },(this));
          winston.debug({message: className + `: getListOfNodeBackups: ` + list});
          return list
        }
      }
    } catch (err){
      winston.error({message: className + `: getListOfNodeBackups: ` + err});
    }
  }


  //
  //
  getListOfBackupsForAllNodes(layoutName){
    winston.debug({message: className + `: getListOfBackupsForAllNodes: ${layoutName}`});
    try{
      if (layoutName){
        let list = {}
        // need currentUserDirectory, other wise fail
        if (this.currentUserDirectory){
          let backupFolder = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups')
          if (!fs.existsSync(backupFolder)){
            // doesn't exist, so create
            this.createDirectory(backupFolder)      
          }
          // read list of node folders
          winston.debug({message: className + `: getListOfBackupsForAllNodes: backupFolder: ${backupFolder}`});
          var nodeFolders = fs.readdirSync(backupFolder)
          winston.debug({message: className + `: getListOfBackupsForAllNodes: nodeFolders: ${JSON.stringify(nodeFolders, null, " ")}`});

          nodeFolders.forEach(node => {
            try{
              winston.debug({message: className + `: getListOfBackupsForAllNodes: node: ${node}`});
              // should be  afolder name in the form Nodexxx, where xxx is numberic, so check this
              if (node.startsWith("Node")){
                if (!Number.isNaN(parseInt(node.substring(4)))){
                  winston.debug({message: className + `: getListOfBackupsForAllNodes: nodeNumber: ${parseInt(node.substring(4))}`});
                  var nodeList = fs.readdirSync(path.join(backupFolder, node)).filter(function (file) {
                    return fs.statSync(path.join(backupFolder, node, file)).isFile();
                  },(this));
                  list[node] = nodeList
                }
              }
            } catch (err){
              winston.error({message: className + `: getListOfBackupsForAllNodes: ${err}`});            
            }
          })
          winston.debug({message: className + `: eventBus LIST_OF_BACKUPS_FOR_ALL_NODES: ${JSON.stringify(list, null, " ")}`});
          this.eventBus.emit ('LIST_OF_BACKUPS_FOR_ALL_NODES', list) 
          return list
        }
      }
    } catch (err){
      winston.error({message: className + `: getListOfBackupsForAllNodes: ` + err});
    }
  }

  //
  //
  renameNodeBackup(layoutName, nodeNumber, fileName, newFileName){
    winston.debug({message: className + `: renameNodeBackup: ${fileName} to ${newFileName}`});
    var backupFolder = path.join(this.currentUserDirectory, 'layouts', layoutName, 'backups', 'Node' + nodeNumber)
    try{
      fs.renameSync(path.join(backupFolder, fileName), path.join(backupFolder, newFileName), () => {
      });    
    } catch(err){
      winston.info({message: className + `: renameNodeBackup: ` + err});
    }
    return this.getListOfNodeBackups(layoutName, nodeNumber);
  }

  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // log file methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  
  //
  //
  readLogFile(fileName){
    try{
    var filePath = path.join(this.logsPath, fileName)
    let data = btoa(fs.readFileSync(filePath))
    return data
    } catch(err){
      winston.error({message: className + `: readLogFile: ` + err});      
    }
  }

  //
  //
  writeBusTraffic(data){
    // use {flags: 'a'} to append and {flags: 'w'} to erase and write a new file
    this.bustrafficLogStream.write(utils.getTimestamp() + ' ' + data + "\r\n");
  }

  //
  //
  writeBootloaderdata(data){
    // use {flags: 'a'} to append and {flags: 'w'} to erase and write a new file
    var time = new Date()
    var timeStamp = String(time.getHours()).padStart(2, '0') + ':' 
      + String(time.getMinutes()).padStart(2, '0') + ':' 
      + String(time.getSeconds()).padStart(2, '0')
    this.bootloaderDataLogStream.write(timeStamp + ' ' + data + "\r\n");
  }

  //
  // writes data into a log file
  //
  writeLogFile(fileName, data){
    let filePath = path.join(this.logsPath, fileName)
    try{      
      winston.debug({message: className + `: writeLogFile: ${filePath}`});
      jsonfile.writeFileSync(filePath, data, {spaces: 2, EOL: '\r\n'})
    } catch (error){
      winston.debug({message: className + `: writeLogFile: ${error}`});
    }
  }

  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // Layout methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------


  //
  //
  getCurrentLayoutFolder(){return this.currentLayoutFolder}
  setCurrentLayoutFolder(folder){
    if (this.currentUserDirectory){
      // check folder name not blank, set to default if so...
      if (folder == undefined) {folder = defaultLayoutData.layoutDetails.title}
      this.currentLayoutFolder = folder
      // now create current layout folder if it doesn't exist
      if (this.createDirectory(this.currentUserDirectory + '/layouts/' + this.currentLayoutFolder)) {
        // if freshly created, create blank layout file & directory, using folder name as layout name
        this.createLayoutFile(this.currentUserDirectory, this.currentLayoutFolder)
      }
    }
  }


  // return true if default layout freshly created
  // false if it already existed
  createLayoutFile(directory, name){
    // ensure result is uppercase
    let layoutName = name.toUpperCase()
    winston.debug({message: className + `: createLayoutFile: ` + directory + ' ' + layoutName});      
    var result = false
    try{
      this.createDirectory(path.join(directory, 'layouts'))
      if (fs.existsSync(path.join(directory, 'layouts', layoutName, 'layoutData.json'))) {
        winston.debug({message: className + `: layoutData file exists`});
        result = false
      } else {
          winston.debug({message: className + `: layoutData file not found - creating new one`});
          // use defaultLayoutDetails
          var newLayout = defaultLayoutData
          newLayout.layoutDetails.title = layoutName
          this.createDirectory(path.join(directory, 'layouts', layoutName))
          jsonfile.writeFileSync(path.join(directory, 'layouts', layoutName, 'layoutData.json'), newLayout, {spaces: 2, EOL: '\r\n'})
          result = true
      }
    } catch(err){
      winston.error({message: className + `: createLayoutFile: ` + err});      
    }
    return result
  }

  //
  //
  getListOfLayouts(){
    winston.debug({message: className + `: get_layout_list: ` + this.currentUserDirectory});
    try{
      if (this.currentUserDirectory){
        var list = fs.readdirSync(path.join(this.currentUserDirectory, 'layouts')).filter(function (file) {
          return fs.statSync(path.join(this.currentUserDirectory, 'layouts', file)).isDirectory();
        },(this));
        winston.debug({message: className + `: get_layout_list: ` + list});
        this.eventBus.emit ('LAYOUTS_LIST', list) 
        return list // return value used for unit tests
      }
    } catch(err){
      winston.error({message: className + `: get_layout_list: ` + err});
    }
  }

  //
  //
  deleteLayoutFolder(folder){
    winston.info({message: className + `: deleteLayoutFolder: ` + folder});
    try {
      if (this.currentUserDirectory){
        // check folder name not blank
        if (folder != undefined) {
          var folderPath = path.join(this.currentUserDirectory, '/layouts/', folder )
          fs.rmSync(folderPath, { recursive: true }) 
        }
      }
    } catch (err) {
      winston.error({message: className + ': deleteLayoutFolder: ' + err});
    }
  }

  //
  //
  copyLayout(sourceLayout, destinationLayout){
    // ensure result is uppercase
    destinationLayout = destinationLayout.toUpperCase()
    try{
      let layoutsPath = path.join(this.currentUserDirectory, "layouts")
        winston.debug({message: className + `: copyLayout: Src ${path.join(layoutsPath, sourceLayout)} Dst ${path.join(layoutsPath, destinationLayout)}` });
        fs.cpSync(path.join(layoutsPath, sourceLayout), path.join(layoutsPath, destinationLayout), { recursive: true })
        // now change the title of the copied layout
        let filePath = path.join(layoutsPath, destinationLayout, "layoutData.json")
        let layoutData = jsonfile.readFileSync(filePath)
        layoutData.layoutDetails.title = destinationLayout
        jsonfile.writeFileSync(filePath, layoutData, {spaces: 2, EOL: '\r\n'})
        // now update layouts list
        this.getListOfLayouts()
      } catch(e){
        winston.error({message: className + `: readLayoutData: copyLayout ${e}`});
      }
  }

  // reads/writes layoutDetails file from/to current layout folder
  //
  readLayoutData(){
    var file = defaultLayoutData // preload with default in case read fails
    // does folder exist?
    if (this.getCurrentLayoutFolder() == undefined) {
      winston.info({message: className + `: readLayoutData: currentLayoutFolder undefined`});
      this.setCurrentLayoutFolder(defaultLayoutData.layoutDetails.title)
    }
    if(this.currentUserDirectory){
      var filePath = path.join( this.currentUserDirectory, "layouts", this.getCurrentLayoutFolder())
      // does layoutData filse exist?
      if (!fs.existsSync(path.join(filePath, "layoutData.json"))){
        // doesn't exist, so create
        this.createLayoutFile(this.currentUserDirectory, this.getCurrentLayoutFolder())
      }
      // ok, folder & file should now exist - read it
      try{
        winston.info({message: className + `: readLayoutData: reading ` + path.join(filePath, "layoutData.json")});
        file = jsonfile.readFileSync(path.join(filePath, "layoutData.json"))
      } catch {
        winston.info({message: className + `: readLayoutData: Error reading ` + path.join(filePath, "layoutData.json")});
        // couldn't read the layout, so get the default layout instead...
        try {
          this.setCurrentLayoutFolder(defaultLayoutData.layoutDetails.title)
          filePath = path.join(this.currentUserDirectory, 'layouts', this.getCurrentLayoutFolder())
          winston.info({message: className + `: readLayoutData: reading ` + path.join(filePath, "layoutData.json")});
          file = jsonfile.readFileSync(path.join(filePath, "layoutData.json"))
        } catch {
          // ok, totally failed, so load with defaults
          winston.error({message: className + `: readLayoutData: Error reading ` + path.join(filePath, "layoutData.json")});
          winston.info({message: className + `: readLayoutData: defaults loaded`});
          file = defaultLayoutData
        }
        let data = {
          message: "LayoutData file read failed",
          caption: "reverting to default layout",
          type: "warning",
          timeout: 0
        }
        this.eventBus.emit ('SERVER_NOTIFICATION', data) 
      }
    }
    if (file.layoutDetails == undefined){
      // essential element missing, so rebuild data
      file["layoutDetails"] = defaultLayoutData.layoutDetails
      file.layoutDetails.title = this.getCurrentLayoutFolder()
      file.layoutDetails.subTitle = "rebuilt data"
      file["eventDetails"] = {}
      file["nodeDetails"] = {}
    }
    return file
  }

  
  writeLayoutData(data){
    try{
      if(this.currentUserDirectory){
        var filePath = path.join(this.currentUserDirectory, 'layouts', this.getCurrentLayoutFolder(), "layoutData.json")
        winston.info({message: className + `: writeLayoutData: ` + filePath});
        jsonfile.writeFileSync(filePath, data, {spaces: 2, EOL: '\r\n'})
        this.writeLogFile("layoutData.json", data)
      }
    } catch (err){
      winston.error({message: className + `: writeLayoutData: ` + filePath });
      winston.error({message: className + `: writeLayoutData: ` + err });
    }
  }


  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // nodeConfig methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------


  // reads/writes nodeConfig file to/from system directory
  //
  readNodeConfig(){
    var filePath = this.systemConfigPath + "/nodeConfig.json"
    return jsonfile.readFileSync(filePath)
  }
  writeNodeConfig(data){
    winston.debug({message: className + `: writeNodeConfig:`});
    var filePath = this.systemConfigPath + "/nodeConfig.json"
    jsonfile.writeFileSync(filePath, data, {spaces: 2, EOL: '\r\n'})
    this.writeLogFile("nodeConfig.json", data)
  }


  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // Node Descriptor methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------


  // reads/writes the module descriptors currently in use for nodes to/from system directory
  //
  readNodeDescriptors(){
    var filePath = this.systemConfigPath + "/nodeDescriptors.json"
    return jsonfile.readFileSync(filePath)
  }

  writeNodeDescriptors(data){
    var filePath = this.systemConfigPath + "/nodeDescriptors.json"
    jsonfile.writeFileSync(filePath, data, {spaces: 2, EOL: '\r\n'})
  }


  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // Module Descriptor File methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------



  writeModuleDescriptor(data){
    if (this.currentUserDirectory){
      if (data.moduleDescriptorFilename){
        // don't want location in folder copy, in case it's copied
        delete data.moduleDescriptorLocation
        try {
          // always write to user directory - check it exists first
          if (this.createDirectory(path.join(this.currentUserDirectory, 'modules')))
          winston.info({message: className + ': writeModuleDescriptor ' + data.moduleDescriptorFilename})
          var filePath = path.join(this.currentUserDirectory, "modules", data.moduleDescriptorFilename)
          jsonfile.writeFileSync(filePath, data, {spaces: 2, EOL: '\r\n', flag:'w'})
          // clear cached file list so it gets re-read next time accessed
          this.userModuleDescriptorFileList = []
        } catch(e){
          winston.error({message: className + ': writeModuleDescriptor ' + data.moduleDescriptorFilename + ' ERROR ' + e})
        }
      } else{
        winston.error({message: className + ': writeModuleDescriptor - no moduleDescriptorName'})
      }
    }
  }


  deleteMDF(filename){
    var filePath = this.currentUserDirectory + "/modules/" + filename
    winston.debug({message: className + `: deleteMDF: ` + filePath});
    try {
      fs.rmSync(filePath) 
    } catch(err){
      winston.info({message: className + `: deleteMDF: ` + err});
    }     
  }


  getMDF(location, filename){
    var moduleDescriptor
    var filePath = undefined
    if (location == 'SYSTEM'){
      filePath = this.systemConfigPath + "/modules/" + filename
    }
    else if (location == 'USER'){
      filePath = this.currentUserDirectory + "/modules/" + filename
    }
    try {
      winston.debug({message: className + `: getMDF: ` + filePath});
      moduleDescriptor = jsonfile.readFileSync(filePath) 
      moduleDescriptor['moduleDescriptorFilename'] = filename
      moduleDescriptor['moduleDescriptorLocation'] = location
    } catch(err){
      winston.info({message: className + `: getMDF: ` + err});
    }     
    return moduleDescriptor
  }


  //
  // Get merged list of matching files from both USER & SYSTEM locations
  //
  getModuleDescriptorFileList(moduleDescriptor){
    winston.debug({message: className + ': getModuleDescriptorFileList ' + moduleDescriptor})
    var result =[]
    try{
      if (this.currentUserDirectory){
        if (this.userModuleDescriptorFileList.length == 0){
          this.userModuleDescriptorFileList = fs.readdirSync(path.join(this.currentUserDirectory, 'modules'))
          //winston.debug({message: className + ': getModuleDescriptorFileList ' + JSON.stringify(this.userModuleDescriptorFileList)})
        }
      }
      if (this.systemConfigPath){
        if (this.systemModuleDescriptorFileList.length == 0){
          this.systemModuleDescriptorFileList = fs.readdirSync(path.join(this.systemConfigPath, 'modules'))
          //winston.debug({message: className + ': getModuleDescriptorFileList ' + JSON.stringify(this.systemModuleDescriptorFileList)})
        }
      }
    } catch (e) {
      winston.error({message: className + ': ERROR getModuleDescriptorFileList: ' + e})
    }
    // To get the module identifier segment, count backwards from the end
    // As the 'name' portion may contain the separater character, so increasing the array count
    this.userModuleDescriptorFileList.forEach(item => {
      var array = item.split('-')
      if (array[array.length-2]){
        if (array[array.length-2] == moduleDescriptor ){
          result.push(item)
        }
      }
    })
    this.systemModuleDescriptorFileList.forEach(item => {
      var array = item.split('-')
      if (array[array.length-2]){
        if (array[array.length-2] == moduleDescriptor ){
          result.push(item)
        }
      }
    })
    winston.debug({message: className + ': getModuleDescriptorFileList: result: ' + JSON.stringify(result)})
    return result
  }

  //
  // Get list of matching files from specified location only
  //
  getMatchingMDFList(location, match){
    var folder
    if (location.toUpperCase() == "SYSTEM"){
      folder = path.join(this.systemConfigPath, 'modules')
    } else {
      folder = path.join(this.currentUserDirectory, 'modules')
    }
    winston.debug({message: className + ': getMatchingMDFList: ' + folder + ' ' + match})
    var result =[]
    var fileList
    try{
      fileList = fs.readdirSync(folder)
      winston.debug({message: className + ': getMatchingMDFList ' + JSON.stringify(this.systemModuleDescriptorFileList)})
    } catch (e) {
      winston.error({message: className + ': ERROR getMatchingMDFList: ' + e})
    }
    try {
      fileList.forEach(item => {
        if (item.includes(match)){
          var filePath = path.join(folder, item)
          var moduleDescriptor = jsonfile.readFileSync(filePath)
          result.push([item, moduleDescriptor.timestamp])
        }
      })
    } catch {
          
    }
    winston.debug({message: className + ': getMatchingMDFList: result: ' + JSON.stringify(result)})
    return result
  }


  //
  // Try to get a matching filename from either USER or SYSTEM locations
  // tries USER first, then SYSTEM
  // returns either filename or undefined
  //
  getMatchingModuleDescriptorFile(moduleIdentifier, version, processorType){
    winston.debug({message: className + ': getMatchingModuleDescriptorFile: moduleIdentifier ' + moduleIdentifier})
    var location
    //
    // first try USER location
    location = 'USER'
    var fileList = this.getMatchingMDFList(location, moduleIdentifier)
    winston.debug({message: className + ': getMatchingModuleDescriptorFile: ' + location + ': ' + JSON.stringify(fileList)})
    var fileName = this.getMatchingModuleDescriptorFilenameUsingList(moduleIdentifier, version, processorType, fileList)
    //
    // if no luck, try SYSTEM location
    if (fileName == undefined) {
      location = 'SYSTEM'
      fileList = this.getMatchingMDFList(location, moduleIdentifier)
      winston.debug({message: className + ': getMatchingModuleDescriptorFile: ' + location + ': ' + JSON.stringify(fileList)})
      fileName = this.getMatchingModuleDescriptorFilenameUsingList(moduleIdentifier, version, processorType, fileList)
    }
    //
    // ok, if we have actually found a matching file,then read it
    var moduleDescriptor
    if (fileName != undefined) {
      winston.debug({message: className + `: getMatchingModuleDescriptorFile: filename ${fileName}`})
      moduleDescriptor = this.getMDF(location, fileName)
    } else {
      winston.debug({message: className + `: getMatchingModuleDescriptorFile: filename undefined`})
    }
    return moduleDescriptor
  }

  // try to find a matching filename from the supplied filelist
  // tries with the processor type option first
  // but if no success, tries for match with files with no processor type
  // note conversions to uppercase so tolerant of lowercase in either supplied arguments or filename
  //
  getMatchingModuleDescriptorFilenameUsingList(moduleIdentifier, version, processorType, fileList){
    var filename = undefined
    winston.debug({message: className + ': processorType ' + '--' + processorType})
    for (let i=0; i< fileList.length; i++){
      // check for file with matching processor type first
      // note we convert both to upper case, so will match any combination
      if (fileList[i][0].toUpperCase().includes('--' + processorType.toUpperCase())){
        winston.debug({message: className + ': with processorType ' + JSON.stringify(fileList[i])})
        if (fileList[i][0].toUpperCase().includes(moduleIdentifier + '-' + version.toUpperCase())){
          filename = fileList[i][0]
          break
        }
      }
      // ok, check files that don't include the processor type
      // note that we turn the filename to upper case, so checks absence of both --p and --P
      if (!fileList[i][0].toUpperCase().includes('--P')){
        winston.debug({message: className + ': without processorType ' + JSON.stringify(fileList[i])})
        if (fileList[i][0].toUpperCase().includes(moduleIdentifier + '-' + version.toUpperCase())){
          filename = fileList[i][0]
          break
        }
      }
    }
    winston.debug({message: className + ': getMatchingModuleDescriptorFilenameUsingList: file: ' + filename})
    return filename
  }


  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------
  // Other methods
  //-----------------------------------------------------------------------------------------------
  //-----------------------------------------------------------------------------------------------

  // read config file, so use fixed config directory
  //
  readConfigFile(file){
    try{
      return jsonfile.readFileSync(path.join(this.systemConfigPath, file))
    } catch{
      return {}
    }
  }


  // static file, so use fixed location
  //
  readMergConfig(){
    var filePath = this.systemConfigPath + "/mergConfig.json"
    return jsonfile.readFileSync(filePath)
  }


  // static file, so use fixed location
  //
  readServiceDefinitions(){
    var filePath = this.systemConfigPath + "/Service_Definitions.json"
    return jsonfile.readFileSync(filePath)
  }
  
  //
  //
  getCbusServerHost(){return (this.cbusServerHost != undefined) ? this.cbusServerHost : '127.0.0.1'}
  setCbusServerHost(cbusServerHost){
    this.cbusServerHost = cbusServerHost
  }

  //
  //
  getCbusServerPort(){return (this.cbusServerPort != undefined) ? this.cbusServerPort : 5550}
  setCbusServerPort(port){
    this.cbusServerPort = port
  }

  //
  //
  getSocketServerPort(){return  (this.socketServerPort != undefined) ? this.socketServerPort : 5552}
  setSocketServerPort(port){  
    this.socketServerPort = port
  }


  // return true if directory freshly created
  // false if it already existed
  createDirectory(directory) {
    winston.debug({message: className + `: createDirectory: ${directory}` });
    var result = false
    try {
      // check if directory exists
      if (fs.existsSync(directory)) {
          winston.debug({message: className + `: createDirectory: ` + directory + ` Directory exists`});
          result = false
        } else {
          winston.debug({message: className + `: createDirectory: ` + directory + ` Directory not found - creating new one`});
          fs.mkdirSync(directory, { recursive: true })
          result = true
      } 
    } catch (err){
      winston.error({message: className + `: createDirectory: ` + err});
    }
    return result
  }

  createAppStorage(){
    try{
      if (process.env.MMC_SERVER_APP_STORAGE_DIRECTORY) {
        this.appStorageDirectory = process.env.MMC_SERVER_APP_STORAGE_DIRECTORY
        this.createDirectory(this.appStorageDirectory)
        this.createDirectory(path.join(this.appStorageDirectory, 'layouts'))
        this.createDirectory(path.join(this.appStorageDirectory, 'modules'))
        this.createLayoutFile(this.appStorageDirectory, defaultLayoutData.layoutDetails.title)
        return
      }
      // create OS based user directories
      winston.info({message: className + ': createAppStorage: Platform: ' + os.platform()});
      switch (os.platform()) {
        case 'win32':
          this.appStorageDirectory = path.join("C:/ProgramData", "MMC-SERVER")
          break;
        case 'linux':
          this.appStorageDirectory = path.join(os.homedir(), "MMC-SERVER")
          break;
        case 'darwin':    // MAC O/S
          this.appStorageDirectory = path.join(os.homedir(), "MMC-SERVER")
          break;
        default:
          this.appStorageDirectory = path.join("C:/ProgramData", "MMC-SERVER")
      }
      winston.info({message: className + ': createAppStorage: Directory: ' + this.appStorageDirectory});
      this.createDirectory(this.appStorageDirectory)
      winston.info({message: className + ': appStorageDirectory: ' + this.appStorageDirectory});
      // also ensure all the expected folders exists in user directory
      if (this.appStorageDirectory){
        this.createDirectory(path.join(this.appStorageDirectory, 'layouts'))
        this.createDirectory(path.join(this.appStorageDirectory, '/modules'))
        // and default layout exists (creates directory if not there also)
        this.createLayoutFile(this.appStorageDirectory, defaultLayoutData.layoutDetails.title)
      }
    } catch(err){
      winston.error({message: className + ': createAppStorage: ' + err});      
    }
  }

  //
  //
  createAppSettingsFile(directory){
    winston.info({message: className + `: createAppSettingsFile: ` + directory});
    var fileNeedsCreating = true
    try{
      var fullPath = path.join(directory, 'appSettings.json')
      if (fs.existsSync(fullPath)) {
        winston.debug({message: className + `: appSettings file exists`});
        // try to read it, to check it's valid
        try{
          this.appSettings = jsonfile.readFileSync(path.join(this.appStorageDirectory, 'appSettings.json'))
          fileNeedsCreating = false
        } catch {
          winston.error({message: className + `: ` + path.join(this.appStorageDirectory , "appSettings.json") + ` file invalid - create new one`});
          fileNeedsCreating = true 
        }
      } else {
        winston.debug({message: className + `: appSettings file not present - create new one`});
      }
      if(fileNeedsCreating) {
          winston.debug({message: className + `: creating new appSettings.json`});
          const appSettings = {
            "userDataMode": "APP",
            "customUserDirectory": null
          }
          this.appSettings = appSettings
          jsonfile.writeFileSync(fullPath, appSettings, {spaces: 2, EOL: '\r\n'})
      }
    } catch(err){
      winston.error({message: className + `: createAppSettingsFile: ` + err});
    }
  }


} // end class


module.exports = ( arg1, arg2 ) => { return new configuration(arg1, arg2) }
