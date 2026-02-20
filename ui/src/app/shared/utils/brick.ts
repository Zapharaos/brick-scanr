import {SetBrick, UtilsStatus} from '@core/api';
import {Router} from '@angular/router';

export class BrickUtils {
  /**
   * Checks if a brick has a valid element_id
   * @param brick The brick object
   * @returns True if the brick has a valid element_id, false otherwise
   */
  static hasElementID(
    brick?: SetBrick
  ): boolean {
    if (!brick || !brick.id) {
      return false;
    }
    const id = brick.id.element_id;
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
    return brick.ids.some(id => id != null && id.element_id != null && id.element_id.trim().length > 0);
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
      return brick.id!.element_id!.trim();
    }
    if (this.hasElementIds(brick)) {
      const filtered = brick.ids!.filter(id => id != null && id.element_id != null && id.element_id.trim().length > 0);
      return filtered.map(id => id.element_id?.trim()).join(', ');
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
        return 'brick.status.available';
      case UtilsStatus.StatusOutOfStock:
        return 'brick.status.out-of-stock';
      default:
        break;
    }
    return 'brick.status.unknown';
  }

  /**
   * Navigate to element ID page
   * @param router The Angular router
   * @param elementId The element ID to navigate to
   * @param locale The current locale path
   */
  static navigateToElement(router: Router, elementId: string | null | undefined, locale: string): void {
    if (!elementId || elementId.trim().length === 0) {
      return;
    }
    const trimmedId = elementId.trim();
    router.navigate([locale, 'brick', 'element', trimmedId]);
  }

  /**
   * Navigate to design ID page
   * @param router The Angular router
   * @param designId The design ID to navigate to
   * @param locale The current locale path
   */
  static navigateToDesign(router: Router, designId: string | null | undefined, locale: string): void {
    if (!designId || designId.trim().length === 0) {
      return;
    }
    const trimmedId = designId.trim();
    router.navigate([locale, 'brick', 'design', trimmedId]);
  }

  /**
   * Check if an element ID is valid and clickable
   * @param elementId The element ID to check
   * @returns True if the element ID is valid and clickable
   */
  static isElementIdClickable(elementId: string | null | undefined): boolean {
    return elementId != null && elementId.trim().length > 0;
  }

  /**
   * Check if a design ID is valid and clickable
   * @param designId The design ID to check
   * @returns True if the design ID is valid and clickable
   */
  static isDesignIdClickable(designId: string | null | undefined): boolean {
    return designId != null && designId.trim().length > 0;
  }

  /**
   * Get list of element IDs from a brick
   * @param brick The brick object
   * @returns Array of element IDs
   */
  static getElementIds(brick?: SetBrick): string[] {
    if (!brick) {
      return [];
    }

    const ids: string[] = [];

    // Add primary element_id if exists
    if (this.hasElementID(brick)) {
      ids.push(brick.id!.element_id!.trim());
    }

    // Add element IDs from ids array
    if (this.hasElementIds(brick)) {
      const filtered = brick.ids!
        .filter(id => id != null && id.element_id != null && id.element_id.trim().length > 0)
        .map(id => id.element_id!.trim())
        .filter(id => !ids.includes(id)); // Avoid duplicates
      ids.push(...filtered);
    }

    return ids;
  }

  /**
   * Custom filter function for brick tables that handles:
   * - Standard fields (name, color, IDs)
   * - Status field (int) by checking against translated labels
   * - Element IDs in the ids array
   *
   * @param brick The brick to filter
   * @param filterValue The search text
   * @param translateFn Function to translate status labels
   * @returns True if the brick matches the filter
   */
  static customFilter(brick: SetBrick, filterValue: string, translateFn: (key: string) => string): boolean {
    if (!filterValue || filterValue.trim() === '') {
      return true;
    }

    const filterLower = filterValue.toLowerCase().trim();

    // Search in standard fields
    const standardFields = [
      brick.color?.name,
      brick.color?.hex,
      brick.name,
      brick.id?.design_id,
      brick.id?.element_id,
    ];

    for (const field of standardFields) {
      if (field && field.toString().toLowerCase().includes(filterLower)) {
        return true;
      }
    }

    // Search in status (translate the status label and check)
    const statusLabel = this.getStatusLabel(brick);
    const translatedStatus = translateFn(statusLabel);
    if (translatedStatus && translatedStatus.toLowerCase().includes(filterLower)) {
      return true;
    }

    // Search in element IDs array (ids field)
    if (brick.ids && Array.isArray(brick.ids)) {
      for (const id of brick.ids) {
        if (id.element_id && id.element_id.toLowerCase().includes(filterLower)) {
          return true;
        }
      }
    }

    return false;
  }


}
