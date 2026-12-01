export const registrationIntakeRepositoryKey = Symbol('registrationIntakeRepository')
// VC-ADR-071: the same operations WITHOUT a session — the public path (a vehicle owner submits himself)
export const publicRegistrationRepositoryKey = Symbol('publicRegistrationRepository')

export function assertRegistrationIntakeRepository(repository) {
  if (!repository || ['validateCampaign', 'uploadPhoto', 'submit'].some((method) => typeof repository[method] !== 'function')) {
    throw new TypeError('invalid registration intake repository')
  }
  return repository
}
