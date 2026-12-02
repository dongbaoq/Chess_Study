// Run with: node --experimental-vm-modules --test tests/opening-branch-deletion.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const context=vm.createContext({
 document:{
  addEventListener(){},
  removeEventListener(){},
  createElement(){return {listeners:{},style:{},addEventListener(name,handler){this.listeners[name]=handler},setAttribute(){},focus(){},remove(){this.isConnected=false}}}
 },
 confirm:()=>true
});
const cache=new Map();
async function load(relative){
 const filename=path.resolve(root,relative.split('?')[0]);
 if(!filename.startsWith(root+path.sep))throw new Error('Outside project');
 if(!cache.has(filename))cache.set(filename,new vm.SourceTextModule(fs.readFileSync(filename,'utf8'),{identifier:filename,context}));
 const module=cache.get(filename);
 if(module.status==='unlinked')await module.link((specifier,ref)=>load(path.relative(root,path.resolve(path.dirname(ref.identifier),specifier.split('?')[0]))));
 return module;
}
async function get(relative){const module=await load(relative);if(module.status==='linked')await module.evaluate();return module.namespace;}
const clone=value=>JSON.parse(JSON.stringify(value));

test('deleting the selected move and its continuations preserves records and sibling paths',async()=>{
 const {deleteOpeningContinuations}=await get('library-actions.js');
 const folders=[
  {id:'root',side:'white',parentId:null,name:'Open games',line:'1. e4',note:'Keep root note',moveSymbols:{e4:'!'},blunders:[{moves:['e4','e5','Nf3'],text:'Keep warning'}],extra:{future:true},games:[]},
  {id:'child',side:'white',parentId:'root',name:'Spanish',line:'1. e4 e5 2. Nf3 Nc6',note:'Keep child note',openingVariations:[
   {moves:['e4','e5','Nf3','Nc6'],source:'study'},
   {moves:['e4','e5','Bc4']},
   {moves:['e4','e5']},
   {moves:['e4','c5','Nf3']},
   {futureFormat:{keep:true}}
  ],games:[{id:'g1',name:'Game',pgn:'1. e4 e5',notes:{e4:'Keep game note'},extra:'keep'}]},
  {id:'other',side:'white',parentId:null,name:'Queen pawn',line:'1. d4 d5',games:[]},
 ];
 const before=clone(folders);
 const result=deleteOpeningContinuations(folders,['root','child'],['e4','e5']);
 assert.equal(JSON.stringify(result),JSON.stringify({ok:true,changed:true}));
 assert.equal(folders[0].line,before[0].line);
 assert.equal(folders[1].line,'1. e4');
 assert.deepEqual(folders[1].openingVariations,[
  {moves:['e4'],source:'study'},
  {moves:['e4','c5','Nf3']},
  {futureFormat:{keep:true}}
 ]);
 assert.deepEqual(folders[0].note,before[0].note);
 assert.deepEqual(folders[0].moveSymbols,before[0].moveSymbols);
 assert.deepEqual(folders[0].blunders,before[0].blunders);
 assert.deepEqual(folders[1].games,before[1].games);
 assert.deepEqual(folders[2],before[2]);
});

test('an unreadable variation field blocks deletion without mutating the library',async()=>{
 const {deleteOpeningContinuations}=await get('library-actions.js');
 const folders=[{id:'root',line:'1. e4 e5',openingVariations:{unknown:'format'},games:[]}];
 const before=clone(folders);
 const result=deleteOpeningContinuations(folders,['root'],['e4']);
 assert.equal(result.ok,false);
 assert.deepEqual(folders,before);
});

test('deletion requires an actual selected move',async()=>{
 const {deleteOpeningContinuations}=await get('library-actions.js');
 const folders=[{id:'root',line:'1. e4 e5',games:[]}],before=clone(folders);
 const result=deleteOpeningContinuations(folders,['root'],[]);
 assert.equal(result.ok,false);
 assert.deepEqual(folders,before);
});

test('the app rolls continuation deletion back when saving fails',async()=>{
 const {deleteOpeningContinuations}=await get('library-actions.js');
 const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
 const handler=source.split('\n').find(line=>line.startsWith('function removeOpeningContinuations('));
 assert.ok(handler);
 const folders=[{id:'root',line:'1. e4 e5 2. Nf3',note:'Keep note',games:[]}];
 let restored=false,resetPosition=null;
 const context={
  folders,storageBlocked:false,engine:{moves:['e4','e5'],index:1},currentMoveTree:{openingFolderIds:['root']},
  currentGame:()=>null,hasOpeningContinuations:()=>true,formatLine:moves=>moves.join(' '),
  currentFolder:()=>({name:'Open games'}),
  confirmAction:(title,description,label,action)=>action(),
  setPosition:text=>{resetPosition=text;return true},
  saveCheckpoint:()=>true,
  captureLibraryState:()=>({folders:clone(context.folders)}),
  deleteOpeningContinuations,
  save:()=>false,
  restoreLibraryState:state=>{context.folders=state.folders;restored=true},
  updateMatch(){},render(){},toast(){},showStorageFailure(){}
 };
 vm.runInContext(handler,vm.createContext(context));
 context.removeOpeningContinuations();
 assert.equal(context.folders[0].line,'1. e4 e5 2. Nf3');
 assert.equal(context.folders[0].note,'Keep note');
 assert.equal(restored,true);
 assert.equal(resetPosition,'');
});

test('the tree exposes the selected opening family for scoped continuation deletion',async()=>{
 const {buildMoveTree}=await get('move-tree.js');
 const tree=buildMoveTree({
  folders:[{id:'root',name:'Open games',side:'white',parentId:null,line:'1. e4 e5',openingVariations:[{moves:['e4','c5']}]}],
  folderId:'root',moves:['d4','d5'],index:2
 });
 const child=(node,san)=>node.children.find(move=>move.san===san);
 assert.equal(JSON.stringify(tree.openingFolderIds),JSON.stringify(['root']));
 assert.ok(child(child(tree,'e4'),'e5'));
 assert.ok(child(child(tree,'e4'),'c5'));
 assert.ok(child(tree,'d4'));
});

test('the opening explorer explains the visible delete-after-moves control',async()=>{
 const {createMoveTreeView}=await get('move-tree-view.js');
 const container={
  innerHTML:'',
  addEventListener(){},
  removeEventListener(){},
  querySelectorAll(){return[]},
  querySelector(){return null},
  contains(){return true}
 };
 const view=createMoveTreeView({container});
 view.render({san:null,ply:0,moves:[],children:[],folders:[],blunders:[],gameMode:false});
 assert.match(container.innerHTML,/Delete after moves removes the selected move and its continuations/);
 view.destroy();
});
