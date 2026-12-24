import MovementVisual from './MovementVisual';

export default function NeckShoulderVisual({step,seconds}:{step:number;seconds:number}){
  return <MovementVisual activityId="desk-stretch" step={step} seconds={seconds}/>;
}
