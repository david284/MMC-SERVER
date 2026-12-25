const fs = require('fs');
const jsonfile = require('jsonfile')
const path = require('path');


exports.create_test_MDF_files = function create_test_MDF_files(config){
  var testContent = {"timestamp":Date.now()}

  // ensure the following files exist
  //                            System:  User:   tests
  // MDFTEST-YYYY-1a--P11.json      Y       Y     select from user, version case, processor
  // MDFTEST-YYYY-1b.json           Y       Y     select from user, version case, no processor
  // MDFTEST-YYYY-1c--p11.json      N       Y     select from user, version case, processor case
  // MDFTEST-YYYY-2a.json           Y       N     select from system, version case, no processor
  // MDFTEST-YYYY-2a--p11.json      Y       N     select from system, version case, processor case
  //

  // ensure 'system' modules directory exists
  config.createDirectory(path.join(config.systemDirectory, "config", "modules"))
  // write test files
  var testFilePath = path.join(config.systemDirectory, "config", "modules", "MDFTEST-YYYY-1a--P11.json")
  jsonfile.writeFileSync(testFilePath, testContent)
  testFilePath = path.join(config.systemDirectory, "config", "modules", "MDFTEST-YYYY-1b.json")
  jsonfile.writeFileSync(testFilePath, testContent)
  testFilePath = path.join(config.systemDirectory, "config", "modules", "MDFTEST-YYYY-2a.json")
  jsonfile.writeFileSync(testFilePath, testContent)
  testFilePath = path.join(config.systemDirectory, "config", "modules", "MDFTEST-YYYY-2a--p11.json")
  jsonfile.writeFileSync(testFilePath, testContent)

  // ensure 'user' modules directory exists
  config.createDirectory(path.join(config.singleUserDirectory, "modules"))
  // write test files
  testFilePath = path.join(config.singleUserDirectory, "modules", "MDFTEST-YYYY-1a--P11.json")
  jsonfile.writeFileSync(testFilePath, testContent)
  testFilePath = path.join(config.singleUserDirectory, "modules", "MDFTEST-YYYY-1b.json")
  jsonfile.writeFileSync(testFilePath, testContent)
  testFilePath = path.join(config.singleUserDirectory, "modules", "MDFTEST-YYYY-1c--p11.json")
  jsonfile.writeFileSync(testFilePath, testContent)
}

