// 제품 분류(플레인 / 맛 / 반제품)를 저장된 값으로만 정한다. 제품 이름이나 id 로 추측하지 않는다.
const CATEGORIES = ['plain', 'flavor', 'sub_ingredient'];

/**
 * @param {{ category?: string, isFlavor?: boolean, isSubIngredient?: boolean }} p
 *   category 가 있으면 그것을 쓰고, 없으면 isSubIngredient / isFlavor 플래그, 그것도 없으면 플레인.
 * @returns {{ category: 'plain'|'flavor'|'sub_ingredient', isFlavor: boolean, isSubIngredient: boolean }}
 */
export const resolveProductCategory = ({ category, isFlavor, isSubIngredient } = {}) => {
  let resolved;
  if (CATEGORIES.includes(category)) resolved = category;
  else if (isSubIngredient === true) resolved = 'sub_ingredient';
  else if (isFlavor === true) resolved = 'flavor';
  else resolved = 'plain';
  return {
    category: resolved,
    isFlavor: resolved === 'flavor',
    isSubIngredient: resolved === 'sub_ingredient'
  };
};
