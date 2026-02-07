import {SetSetExternal, SetStatus} from '@core/api';

export class SetUtils {

  /**
   * Get the severity level for a set status
   * @param set The set object
   * @returns The severity level as a string
   */
  static getStatusSeverity(
    set?: SetSetExternal
  ): string {
    switch (set?.status) {
      case SetStatus.StatusAvailable:
        return 'success';
      case SetStatus.StatusBackorder:
      case SetStatus.StatusOutOfStock:
        return 'warning';
      case SetStatus.StatusRetired:
        return 'danger';
      default:
        break;
    }
    return 'info';
  }

  /**
   * Get the translation key for a set status label
   * @param set The set object
   * @returns The translation key as a string
   */
  static getStatusLabelKey(
    set?: SetSetExternal
  ): string {
    switch (set?.status) {
      case SetStatus.StatusAvailable:
        return 'set.status.available';
      case SetStatus.StatusBackorder:
        return 'set.status.backorder';
      case SetStatus.StatusOutOfStock:
        return 'set.status.out-of-stock';
      case SetStatus.StatusRetired:
        return 'set.status.retired';
      default:
        return 'set.status.unknown';
    }
  }

  /**
   * Check if a set has any bricks
   * @param set The set object
   * @returns True if the set has bricks, false otherwise
   */
  static hasBricks(
    set?: SetSetExternal
  ): boolean {
    return !!set?.bricks && set.bricks.length > 0;
  }
}
