export function MutationFields({operation,id}:{operation:string;id?:string}) {
  return <><input name="operation" type="hidden" value={operation}/>{id&&<input name="id" type="hidden" value={id}/>}</>;
}
export function ReportNotice({message}:{message?:string}) { return message ? <p className="notice" role="status">{message}</p> : null; }

