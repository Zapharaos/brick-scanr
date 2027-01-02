import {of, throwError} from 'rxjs';
import {BrickComponent} from './brick.component';

describe('BrickComponent', () => {
  const setup = () => {
    const api = jasmine.createSpyObj('api', ['fetchBrickDetailsByDesign']);
    const router = jasmine.createSpyObj('router', ['navigate']);
    const component = new BrickComponent(api, router, {} as any, {getUrlPath: () => 'en-us'} as any,
      {} as any, {} as any, {setEntityName: () => {}} as any);
    return {api, router, component};
  };

  it('keeps a visible error when the server fails, and clears it on retry', () => {
    const {api, component} = setup();
    api.fetchBrickDetailsByDesign.and.returnValue(throwError(() => ({status: 500})));
    component.fetchDetailsDesign('3001');
    expect(component.errorKey).toBe('home.search.errors.brick-failed');
    expect(component.loading).toBeFalse();

    api.fetchBrickDetailsByDesign.and.returnValue(of({}));
    component.fetchDetailsDesign('3001');
    expect(component.errorKey).toBeUndefined();
  });

  it('shows the not-found page, at the same address, when the brick does not exist', () => {
    const {api, router, component} = setup();
    api.fetchBrickDetailsByDesign.and.returnValue(throwError(() => ({status: 404})));
    component.fetchDetailsDesign('nope');
    expect(router.navigate).toHaveBeenCalledWith(['/en-us', 'not-found'], jasmine.objectContaining({skipLocationChange: true}));
    expect(component.errorKey).toBeUndefined();
  });
});
