// Compare the wire contract after resolving local references and equivalent JSON Schema unions.
export function contractOf(doc) {
  const options = values => values.map(schema).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  function schema(s) {
    if (!s) return null
    if (s.$ref) return schema(s.$ref.slice(2).split("/").reduce((value,key)=>value[key],doc))
    const result = {}
    // A type array is an inclusive union. Constraints alongside a union
    // still apply, and oneOf excludes values matching multiple branches.
    if (Array.isArray(s.type) && !s.anyOf)
      result.anyOf = options(s.type.map(type => ({type})))
    else if (s.type !== undefined) result.type = s.type
    if (s.anyOf) result.anyOf = options(s.anyOf)
    if (s.oneOf) result.oneOf = options(s.oneOf)
    for (const key of ["enum","const","minimum","maximum","pattern","additionalProperties"])
      if (s[key] !== undefined) result[key] = s[key]
    if (s.required) result.required = [...s.required].sort()
    if (s.properties) result.properties = Object.fromEntries(Object.entries(s.properties)
      .map(([key,field])=>[key,schema(field)]))
    if (s.items) result.items = schema(s.items)
    if (s.allOf) result.allOf = s.allOf.map(schema)
    return result
  }
  const content = obj => Object.fromEntries(Object.entries(obj?.content ?? {}).map(([type,media])=>[type,schema(media.schema)]))
  return Object.entries(doc.paths).flatMap(([path,methods])=>Object.entries(methods).map(([method,op])=>({
    path,method,id:op.operationId,params:(op.parameters ?? []).map(p=>({name:p.name,in:p.in,required:!!p.required,schema:schema(p.schema)})),
    body:content(op.requestBody),required:!!op.requestBody?.required,
    responses:Object.fromEntries(Object.entries(op.responses).map(([code,response])=>[code,content(response)]))
  }))).sort((a,b)=>(a.path+a.method).localeCompare(b.path+b.method))
}
