'use client';
import {stateNames,usStates} from './us-states';

export default function PracticeStatesPicker({value,onChange,disabled=false}:{value:string;onChange:(value:string)=>void;disabled?:boolean}){
 const selected=value.split(',').map(code=>code.trim()).filter(Boolean);
 return <div className="language-picker">
  <label>States where you practice
   <select disabled={disabled} value="" onChange={event=>onChange([...selected,event.target.value].join(', '))}>
    <option value="" disabled>Add a state…</option>
    {usStates.map((code,index)=>!selected.includes(code)&&<option key={code} value={code}>{stateNames[index]}</option>)}
   </select>
  </label>
  <input type="hidden" name="practiceStates" value={value}/>
  {selected.length>0&&<div style={{display:'flex',flexWrap:'wrap',gap:6}}>{selected.map(code=>{
   const name=stateNames[usStates.findIndex(state=>state===code)];
   return <span className="language-selection" key={code}>{name}<button type="button" disabled={disabled} aria-label={'Remove '+name} onClick={()=>onChange(selected.filter(state=>state!==code).join(', '))}>×</button></span>;
  })}</div>}
 </div>;
}
