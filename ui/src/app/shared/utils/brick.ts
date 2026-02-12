import {SetBrick, UtilsStatus} from '@core/api';

export class BrickUtils {
  /**
   * Checks if a brick has a valid element_id
   * @param brick The brick object
   * @returns True if the brick has a valid element_id, false otherwise
   */
  static hasElementID(
    brick?: SetBrick
  ): boolean {
    if (!brick) {
      return false;
    }
    const id = brick.element_id;
    return typeof id === 'string' && id.trim().length > 0;
  }

  /**
   * Checks if a brick has elementIDs
   * @param brick The brick object
   * @returns True if the brick has elementIDs, false otherwise
   */
  static hasElementIds(
    brick?: SetBrick
  ): boolean {
    if (!brick || !Array.isArray(brick.ids)) {
      return false;
    }
    return brick.ids.some(id => id != null && id.trim().length > 0);
  }

  /**
   * Retrieves the first valid element ID from the brick's ids array.
   * @param brick The brick object
   * @returns The first valid element ID as a string, or undefined if no valid IDs are found
   */
  static getFirstElementID(
    brick?: SetBrick
  ): string | undefined {
    if (!brick || !Array.isArray(brick.ids)) {
      return undefined
    }
    const first = brick.ids!.find(id => id != null && id.trim().length > 0);
    return first ? first.trim() : undefined;
  }

  /**
   * Retrieves the primary element ID of a brick for display purposes.
   * It first checks for a valid element_id; if not present, it falls back to the first element ID in the ids array.
   * If no element IDs are available, it returns an empty string.
   * @param brick The brick object
   * @returns The primary element ID as a string, or an empty string if no element IDs are available
   */
  static formatElementIdsForDisplay(
    brick?: SetBrick
  ): string {
    if (!brick) {
      return ""
    }
    if (this.hasElementID(brick)) {
      return brick.element_id!.trim();
    }
    if (this.hasElementIds(brick)) {
      const filtered = brick.ids!.filter(id => id != null && id.trim().length > 0);
      return filtered.map(id => id.trim()).join(', ');
    }
    return "";
  }

  /**
   * Get the severity level for a brick status
   * @param brick The brick object
   * @returns The severity level as a string
   */
  static getStatusSeverity(
    brick?: SetBrick
  ) {
    switch (brick?.status) {
      case UtilsStatus.StatusAvailable:
        return 'success';
      case UtilsStatus.StatusOutOfStock:
        return 'warning';
      default:
        break;
    }
    return 'danger';
  }

  /**
   * Get the translation key for a brick status label
   * @param brick The brick object
   * @returns The translation key as a string
   */
  static getStatusLabel(
    brick?: SetBrick
  ): string {
    switch (brick?.status) {
      case UtilsStatus.StatusAvailable:
        return 'shared.brick.status.available';
      case UtilsStatus.StatusOutOfStock:
        return 'shared.brick.status.out-of-stock';
      default:
        break;
    }
    return 'shared.brick.status.unknown';
  }


}
