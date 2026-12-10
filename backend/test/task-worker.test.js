import test from 'node:test';
import assert from 'node:assert/strict';
import {createTaskWorker,retryDelayMs} from '../src/workers/task-worker.js';
test('retry delay is bounded exponential backoff',()=>{assert.deepEqual([1,2,3,99].map(retryDelayMs),[500,1000,2000,30000]);});
test('worker refuses to start without real candidate and execution adapters',()=>{
 assert.throws(()=>createTaskWorker(),/executeTask adapter/);
 assert.throws(()=>createTaskWorker({executeTask:async()=>null}),/findCandidates service query/);
});
