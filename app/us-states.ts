export const usStates=['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','PR','VI','GU','AS','MP'] as const;

export const stateNames=['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','District of Columbia','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming','Puerto Rico','Virgin Islands','Guam','American Samoa','Northern Mariana Islands'];
export function stateSearch(value:string){const q=value.trim().toLowerCase();const index=usStates.findIndex((code,i)=>code.toLowerCase()===q||stateNames[i].toLowerCase()===q);return index<0?'':usStates[index];}

export function normalizePracticeStates(value:unknown){
 if(value===undefined||value==='')return '';
 if(typeof value!=='string'||value.length>512)throw Error('Choose valid practice states.');
 const codes=value.split(',').map(item=>stateSearch(item));
 if(codes.some(code=>!code))throw Error('Choose valid practice states.');
 return [...new Set(codes)].join(', ');
}
