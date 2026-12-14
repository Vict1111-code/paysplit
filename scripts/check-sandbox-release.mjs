import {checkSandboxRelease} from './sandbox-release-config.mjs'
const result=checkSandboxRelease(process.env,Number(process.versions.node.split('.')[0]))
console.log(JSON.stringify(result))
if(result.state!=='offline_configuration_pass')process.exitCode=1
