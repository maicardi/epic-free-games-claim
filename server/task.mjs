import {randomUUID} from 'node:crypto';
export function createTasks(limit=10){
 const tasks=new Map();let active=null;
 return {
 start(kind){if(active)throw Error('Operazione in corso');const task={id:randomUUID(),kind,state:'running',started:new Date().toISOString(),ended:null,lines:[],warnings:0,errors:0};tasks.set(task.id,task);active=task;while(tasks.size>limit)tasks.delete(tasks.keys().next().value);return task.id},
 line(key,vars={},level='info'){if(!active)return;active.lines.push({at:new Date().toISOString(),key,vars,level});if(level==='error')active.errors++;if(level==='warning')active.warnings++;if(active.lines.length>1000)active.lines.shift()},
 finish(failed=false){if(!active)return;active.state=failed||active.errors?'error':active.warnings?'warning':'done';active.ended=new Date().toISOString();active=null},
 get(id){return tasks.get(id)||null},current(){return active?.id??null}
 }
}
