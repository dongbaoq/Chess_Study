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

test('deleting a repertoire branch truncates saved lines and preserves folder records and unrelated paths',async()=>{
 const {deleteOpeningContinuation}=await get('library-actions.js');
 const folders=[
  {id:'root',side:'white',parentId:null,name:'Open games',line:'1. e4',note:'Keep root note',moveSymbols:{e4:'!'},blunders:[{moves:['e4','e5','Nf3'],text:'Keep warning'}],extra:{future:true},games:[]},
  {id:'child',side:'white',parentId:'root',name:'Spanish',line:'1. e4 e5 2. Nf3 Nc6',note:'Keep child note',openingVariations:[
   {moves:['e4','e5','Nf3','Nc6'],source:'study'},
   {moves:['e4','e5','Bc4']},
   {moves:['e4','c5','Nf3']},
   {futureFormat:{keep:true}}
  ],games:[{id:'g1',name:'Game',pgn:'1. e4 e5',notes:{e4:'Keep game note'},extra:'keep'}]},
  {id:'other',side:'white',parentId:null,name:'Queen pawn',line:'1. d4 d5',games:[]},
 ];
 const before=clone(folders);
 const result=deleteOpeningContinuation(folders,['root','child'],['e4','e5']);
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
 const {deleteOpeningContinuation}=await get('library-actions.js');
 const folders=[{id:'root',line:'1. e4 e5',openingVariations:{unknown:'format'},games:[]}];
 const before=clone(folders);
 const result=deleteOpeningContinuation(folders,['root'],['e4']);
 assert.equal(result.ok,false);
 assert.deepEqual(folders,before);
});

test('the app rolls branch deletion back when saving fails',async()=>{
 const {deleteOpeningContinuation}=await get('library-actions.js');
 const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
 const handler=source.split('\n').find(line=>line.startsWith('function removeOpeningContinuation('));
 assert.ok(handler);
 const folders=[{id:'root',line:'1. e4 e5',note:'Keep note',games:[]}],saved=false;
 let restored=false;
 const context={
  folders,gameId:null,storageBlocked:false,engine:{moves:[],index:0},
  saveCheckpoint:()=>true,
  captureLibraryState:()=>({folders:clone(context.folders)}),
  deleteOpeningContinuation,
  startsWithMoves:()=>false,
  save:()=>saved,
  restoreLibraryState:state=>{context.folders=state.folders;restored=true},
  updateMatch(){},render(){},toast(){}
 };
 vm.runInContext(handler,vm.createContext(context));
 context.removeOpeningContinuation({moves:['e4'],folderIds:['root']});
 assert.equal(context.folders[0].line,'1. e4 e5');
 assert.equal(context.folders[0].note,'Keep note');
 assert.equal(restored,true);
});

test('the tree marks only saved repertoire moves as deletable',async()=>{
 const {buildMoveTree}=await get('move-tree.js');
 const tree=buildMoveTree({
  folders:[{id:'root',name:'Open games',side:'white',parentId:null,line:'1. e4 e5',openingVariations:[{moves:['e4','c5']}]}],
  folderId:'root',moves:['d4','d5'],index:2
 });
 const child=(node,san)=>node.children.find(move=>move.san===san);
 assert.equal(JSON.stringify(tree.openingFolderIds),JSON.stringify(['root']));
 assert.equal(child(child(tree,'e4'),'e5').isOpening,true);
 assert.equal(child(child(tree,'e4'),'c5').isOpening,true);
 assert.equal(child(tree,'d4').isOpening,undefined);
});

test('right-clicking a saved opening move offers deletion of its continuation',async()=>{
 const {createMoveTreeView}=await get('move-tree-view.js');
 const handlers={};
 const container={
  innerHTML:'',
  addEventListener(name,handler){handlers[name]=handler},
  removeEventListener(){},
  querySelectorAll(){return[]},
  querySelector(){return null},
  contains(){return true}
 };
 let deleted=null;
 const view=createMoveTreeView({container,onDeleteOpening:payload=>{deleted=payload}});
 const move={san:'e4',ply:1,moves:['e4'],children:[],folders:[],blunders:[],isOpening:true};
 view.render({san:null,ply:0,moves:[],children:[move],folders:[],blunders:[],gameMode:false,openingFolderIds:['root']});
 const button={dataset:{treeNode:'1'},closest(){return this},after(menu){this.menu=menu;menu.isConnected=true},focus(){}};
 let prevented=false;
 handlers.contextmenu({target:button,preventDefault(){prevented=true}});
 assert.equal(prevented,true);
 assert.equal(button.menu.textContent,'Delete opening from this move');
 button.menu.listeners.click({stopPropagation(){}});
 assert.equal(JSON.stringify(deleted),JSON.stringify({moves:['e4'],folderIds:['root']}));
 view.destroy();
});
