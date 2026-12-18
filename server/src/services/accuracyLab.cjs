"use strict";
// Frozen approximation for one player. Inputs are mover-relative.
const {min,max,abs,exp,log,atan,tanh,sqrt,sign,pow,PI}=Math
function sigmoid(x){return 1/(1+exp(-max(-700,min(700,x))))}
function field(m,k){
  const x=m[k]
  if(typeof x==="boolean") return Number(x)
  if(!Number.isFinite(x)) throw new TypeError(k)
  return x
}
function evaluate(m,x,mate,k){
  if(m[mate]!=null){
    const value=field(m,mate)
    if(value===0) throw new RangeError(mate)
    return sign(value)*1e9
  }
  return field(m,x)*k
}
const k = 0.0018258436906501221
const a = 12.003650725621878
const r = 0.5266298996289915
const w = -2.9999999999999516
const floor = -22.436577682768245
const R = 0.5266298996289915

function single(m){
  const is_best_move = field(m,"is_best_move")
  const is_forced_move = field(m,"is_forced_move")
  const zB = evaluate(m, "best_eval_cp", "best_mate_score", k)
  const before = sigmoid(zB)
  const zP = evaluate(m, "post_move_eval_cp", "post_mate", k)
  const after = sigmoid(zP)
  const L = (max(0,before-after))*(1-is_best_move)
  const v = min(1,max(0,exp(-a*L)))
  const weight = exp(min(20,max(-20,w*(is_forced_move))))
  return [v,weight]
}

function accuracy(moves){
  if(!Array.isArray(moves)||!moves.length) throw new TypeError("Expected at least one move")
  const n=moves.length,first=moves[0],scores=[]
  let total=0,norm=0,raw
  for(const m of moves){
    const [v,w]=single(m)
    scores.push(100*v)
    total+=w*pow(max(1e-9,v),R)
    norm+=w
  }
  raw = 100*pow(total/norm,1/R)
  raw = floor+(100-floor)*raw/100
  return {game:min(100,max(0,raw)),moves:scores}
}
module.exports={accuracy}
