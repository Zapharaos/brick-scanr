import {of, Subject, throwError} from 'rxjs';
import {SetComponent} from './set.component';

describe('SetComponent', () => {
  const setup = () => {
    const api = jasmine.createSpyObj('api', ['fetchSetDetails']);
    const ws = {failures$: new Subject<any>(), disconnect: () => {}};
    const route = {paramMap: new Subject<any>()};
    const component = new SetComponent({} as any, {} as any, api, ws as any, {} as any, route as any, {} as any,
      {} as any, {} as any, {setEntityName: () => {}} as any);
    component.ngOnInit();
    component.setId = '75375';
    return {api, ws, component};
  };

  it('keeps a visible error when the server fails, and clears it on retry', () => {
    const {api, component} = setup();
    api.fetchSetDetails.and.returnValue(throwError(() => ({status: 500})));
    component.fetchDetails('75375');
    expect(component.errorKey).toBe('home.search.errors.set-failed');

    api.fetchSetDetails.and.returnValue(of({completed: true, set: {name: 'Falcon'}}));
    component.retry();
    expect(component.errorKey).toBeUndefined();
    expect(component.set?.name).toBe('Falcon');
  });

  it('shows an error when its own live session fails, not another one', () => {
    const {ws, component} = setup();
    component.ws = 'mine';
    ws.failures$.next({wsId: 'other', errorKey: 'x'});
    expect(component.errorKey).toBeUndefined();
    ws.failures$.next({wsId: 'mine', errorKey: 'x'});
    expect(component.errorKey).toBe('x');
  });
});
